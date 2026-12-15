import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import {
  aggregateInsights,
  classifyGeminiError,
  computeBackoffDelayMs,
  isAllowedCorsOrigin,
  isValidPdfBuffer,
  packPagesByCharBudget,
  runWithConcurrency,
  sanitizeErrorMessage,
  shouldUseMultimodalFallback,
  type AnalyticsPayload,
} from './pipeline.ts';
import {
  createDocument,
  deleteDocument,
  getAnalytics,
  getDocument,
  listDocuments,
  progressBus,
  saveAnalytics,
  updateDocumentProgress,
  updateDocumentStatus,
  type DocumentProgressEvent,
} from './store.ts';
import {
  analyzePdfMultimodalWithAI,
  extractPdfPages,
  generateInsightsFromAI,
  type GeminiCallOptions,
  type PdfExtractionResult,
} from './gemini.ts';

export interface PipelineDeps {
  extractPdf: (buffer: Buffer) => Promise<PdfExtractionResult>;
  analyzeChunk: (chunkText: string, options?: GeminiCallOptions) => Promise<AnalyticsPayload>;
  analyzeMultimodalPdf: (pdfBuffer: Buffer, options?: GeminiCallOptions) => Promise<AnalyticsPayload>;
}

const defaultDeps: PipelineDeps = {
  extractPdf: extractPdfPages,
  analyzeChunk: generateInsightsFromAI,
  analyzeMultimodalPdf: analyzePdfMultimodalWithAI,
};

export interface ChunkRetryOptions {
  maxRetries?: number;
  totalBudgetMs?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  maxJitterMs?: number;
  onRetry?: (attempt: number, delayMs: number, reason: string) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  rng?: () => number;
}

export async function runWithRetries<T>(
  label: string,
  operation: () => Promise<T>,
  options: ChunkRetryOptions = {},
): Promise<T> {
  const maxRetries = Math.max(1, options.maxRetries ?? 3);
  const totalBudgetMs = Math.max(1000, options.totalBudgetMs ?? 60_000);
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const rng = options.rng ?? Math.random;
  const startTime = now();
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await operation();
    } catch (err) {
      const classified = classifyGeminiError(err);
      const safeMsg = sanitizeErrorMessage(
        err instanceof Error ? err.message : String(err),
      );

      // Do not stack redundant outer retries if key rotation + model fallback already ran
      const exhaustedFailover =
        typeof err === 'object' &&
        err !== null &&
        (err as { exhaustedFailover?: boolean }).exhaustedFailover === true;

      const sanitizedError = new Error(safeMsg || `${label} failed.`);
      if (exhaustedFailover) {
        (sanitizedError as Error & { exhaustedFailover?: boolean }).exhaustedFailover = true;
      }
      lastError = sanitizedError;

      console.warn(
        `[${label}] Attempt ${attempt + 1}/${maxRetries} failed — ${classified.summary}`,
      );

      if (classified.isNonRetryable || exhaustedFailover) {
        throw lastError;
      }

      if (attempt < maxRetries - 1) {
        const remainingMs = totalBudgetMs - (now() - startTime);
        if (remainingMs <= 250) {
          console.warn(`[${label}] Retry budget (${totalBudgetMs}ms) reached; aborting retries.`);
          break;
        }

        const rawDelayMs = computeBackoffDelayMs(attempt, {
          baseDelayMs: options.baseDelayMs ?? 1500,
          maxDelayMs: options.maxDelayMs ?? 12_000,
          maxJitterMs: options.maxJitterMs ?? 400,
          rng,
        });
        const boundedDelayMs = Math.min(rawDelayMs, Math.max(0, remainingMs - 100));

        console.warn(
          `[${label}] Backing off ${boundedDelayMs}ms before retry ${attempt + 2}/${maxRetries}...`,
        );
        options.onRetry?.(attempt + 2, boundedDelayMs, classified.summary);
        if (boundedDelayMs > 0) {
          await sleep(boundedDelayMs);
        }
      }
    }
  }

  throw lastError ?? new Error(`${label} failed after ${maxRetries} attempts.`);
}

export async function processPdfDocument(
  docId: string,
  fileBuffer: Buffer,
  deps: PipelineDeps = defaultDeps,
): Promise<void> {
  try {
    updateDocumentProgress(docId, {
      step: 'extract',
      stage: 'Extracting text layer and page structure from PDF...',
      progress: 18,
    });

    let extraction: PdfExtractionResult = { pages: [], totalPages: 0 };
    try {
      extraction = await deps.extractPdf(fileBuffer);
    } catch (extractErr) {
      const safeExtractMsg = sanitizeErrorMessage(
        extractErr instanceof Error ? extractErr.message : String(extractErr),
      );
      console.warn(
        `[Pipeline] Text extraction failed for ${docId}, falling back to multimodal PDF analysis:`,
        safeExtractMsg,
      );
    }

    if (shouldUseMultimodalFallback(extraction.pages, extraction.totalPages)) {
      updateDocumentProgress(docId, {
        step: 'analyze',
        mode: 'multimodal',
        totalPages: extraction.totalPages || undefined,
        totalChunks: 1,
        processedChunks: 0,
        stage: 'Scanned or visual PDF detected — analyzing pages directly with Gemini multimodal vision...',
        progress: 45,
      });

      const multimodalResult = await runWithRetries(
        'Multimodal PDF',
        () =>
          deps.analyzeMultimodalPdf(fileBuffer, {
            label: 'Multimodal PDF',
            onStatus: (stage) => updateDocumentProgress(docId, { step: 'analyze', stage }),
          }),
        {
          onRetry: (attempt) =>
            updateDocumentProgress(docId, {
              step: 'analyze',
              stage: `Temporary AI demand spike — retrying visual PDF analysis (attempt ${attempt}/3)...`,
            }),
        },
      );

      updateDocumentProgress(docId, {
        step: 'compile',
        processedChunks: 1,
        stage: 'Deduplicating notes, sorting timelines, and compiling flashcards & practice quiz...',
        progress: 92,
      });

      const aggregated = aggregateInsights([multimodalResult]);
      saveAnalytics(docId, aggregated);
      updateDocumentStatus(docId, 'completed');
      return;
    }

    updateDocumentProgress(docId, {
      step: 'chunk',
      mode: 'text',
      totalPages: extraction.totalPages || extraction.pages.length,
      stage: `Extracted ${extraction.pages.length} readable page(s). Filtering noise and packing token-aware chunks...`,
      progress: 30,
    });

    const chunks = packPagesByCharBudget(extraction.pages, 16000, 300);
    if (chunks.length === 0) {
      throw new Error('Document did not contain enough readable text to analyze.');
    }

    let completedChunks = 0;
    updateDocumentProgress(docId, {
      step: 'analyze',
      totalChunks: chunks.length,
      processedChunks: 0,
      stage: `Analyzing chunk 1 of ${chunks.length} with Gemini AI...`,
      progress: 38,
    });

    const insightsResults = await runWithConcurrency(chunks, 2, async (chunk, idx) => {
      const chunkLabel = `Chunk #${idx + 1}`;
      const result = await runWithRetries(
        chunkLabel,
        () =>
          deps.analyzeChunk(chunk, {
            label: chunkLabel,
            onStatus: (stage) =>
              updateDocumentProgress(docId, {
                step: 'analyze',
                processedChunks: completedChunks,
                totalChunks: chunks.length,
                stage: `${chunkLabel}: ${stage}`,
              }),
          }),
        {
          onRetry: (attempt) =>
            updateDocumentProgress(docId, {
              step: 'analyze',
              processedChunks: completedChunks,
              totalChunks: chunks.length,
              stage: `${chunkLabel} hit temporary rate/demand limit — retrying (attempt ${attempt}/3)...`,
            }),
        },
      );
      completedChunks++;
      const chunkProgress = 38 + Math.round((completedChunks / chunks.length) * 50);
      updateDocumentProgress(docId, {
        step: 'analyze',
        processedChunks: completedChunks,
        totalChunks: chunks.length,
        stage:
          completedChunks < chunks.length
            ? `Completed chunk ${completedChunks} of ${chunks.length}. Analyzing remaining content...`
            : `All ${chunks.length} chunk(s) analyzed. Compiling study workspace...`,
        progress: chunkProgress,
      });
      return result;
    });

    updateDocumentProgress(docId, {
      step: 'compile',
      stage: 'Deduplicating insights, sorting timelines, and building flashcards & quiz...',
      progress: 94,
    });

    const aggregated = aggregateInsights(insightsResults);
    saveAnalytics(docId, aggregated);
    updateDocumentStatus(docId, 'completed');
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : 'PDF analytics pipeline failed.';
    const message = sanitizeErrorMessage(rawMessage) || 'PDF analytics pipeline failed.';
    console.error(`[Pipeline] Document ${docId} failed:`, message);
    updateDocumentStatus(docId, 'failed', message);
  }
}

export function createApiRouter(deps: PipelineDeps = defaultDeps): express.Router {
  const router = express.Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 },
  });

  router.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'pagiverse-api' });
  });

  router.post('/upload', upload.single('file'), (req: Request, res: Response) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ detail: 'No PDF file uploaded.' });
      return;
    }

    const hasPdfHint =
      file.mimetype === 'application/pdf' ||
      file.originalname.toLowerCase().endsWith('.pdf');
    if (!hasPdfHint || !isValidPdfBuffer(file.buffer)) {
      res.status(400).json({
        detail: 'Invalid PDF file signature. Please upload a genuine PDF document (%PDF-).',
      });
      return;
    }

    const docId = crypto.randomUUID();
    const doc = createDocument(docId, file.originalname, 1);

    void processPdfDocument(docId, file.buffer, deps);

    res.json(doc);
  });

  router.get('/user/documents', (_req: Request, res: Response) => {
    res.json(listDocuments());
  });

  router.get('/document/:docId', (req: Request, res: Response) => {
    const doc = getDocument(String(req.params.docId));
    if (!doc) {
      res.status(404).json({ detail: 'Document not found.' });
      return;
    }
    res.json(doc);
  });

  /**
   * Real-Time Server-Sent Events (SSE) endpoint emitting granular pipeline progress.
   */
  router.get('/document/:docId/events', (req: Request, res: Response) => {
    const docId = String(req.params.docId);
    const doc = getDocument(docId);
    if (!doc) {
      res.status(404).json({ detail: 'Document not found.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: DocumentProgressEvent) => {
      if (res.writableEnded) return;
      const safePayload: DocumentProgressEvent = {
        ...payload,
        stage: sanitizeErrorMessage(payload.stage),
        ...(payload.error ? { error: sanitizeErrorMessage(payload.error) } : {}),
      };
      res.write(`data: ${JSON.stringify(safePayload)}\n\n`);
    };

    // Emit current snapshot immediately so late subscribers stay in sync
    writeEvent({
      id: doc.id,
      status: doc.status,
      step: doc.step,
      stage: doc.stage,
      progress: doc.progress,
      totalPages: doc.totalPages,
      processedChunks: doc.processedChunks,
      totalChunks: doc.totalChunks,
      mode: doc.mode,
      error: doc.error,
    });

    if (doc.status === 'completed' || doc.status === 'failed') {
      res.end();
      return;
    }

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keep-alive\n\n');
      }
    }, 15000);

    const onProgress = (event: DocumentProgressEvent) => {
      writeEvent(event);
      if (event.status === 'completed' || event.status === 'failed') {
        cleanup();
        res.end();
      }
    };

    const cleanup = () => {
      clearInterval(heartbeat);
      progressBus.off(docId, onProgress);
    };

    progressBus.on(docId, onProgress);
    req.on('close', cleanup);
  });

  router.get('/document/:docId/analytics', (req: Request, res: Response) => {
    const docId = String(req.params.docId);
    const analytics = getAnalytics(docId);
    if (!analytics) {
      res.status(404).json({ detail: 'Rendering...' });
      return;
    }
    res.json(analytics);
  });

  router.delete('/document/:docId', (req: Request, res: Response) => {
    const docId = String(req.params.docId);
    deleteDocument(docId);
    res.json({ message: 'Purged successfully.' });
  });

  router.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    const safeMsg = sanitizeErrorMessage(err?.message || 'Invalid request.');
    console.error('[API Error]', safeMsg);
    res.status(400).json({ detail: safeMsg || 'Invalid request.' });
  });

  return router;
}

export function createApp(deps: PipelineDeps = defaultDeps): express.Express {
  const app = express();

  // Cross-origin support for split Vercel frontend -> Render backend deployments
  // (covers both standard fetch calls and EventSource SSE streams on /api/*)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Vary', 'Origin');
    const origin = req.headers.origin;
    const isAllowedOrigin = Boolean(origin && isAllowedCorsOrigin(origin, process.env));

    if (isAllowedOrigin && origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Cache-Control, Pragma, Authorization',
      );
      res.setHeader('Access-Control-Max-Age', '600');
    }

    if (req.method === 'OPTIONS') {
      if (origin && !isAllowedOrigin) {
        res.status(403).json({ detail: 'Origin not allowed by CORS policy.' });
        return;
      }
      res.status(204).end();
      return;
    }

    next();
  });

  app.use(express.json());
  app.use('/api', createApiRouter(deps));
  return app;
}
