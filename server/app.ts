import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import {
  aggregateInsights,
  isValidPdfBuffer,
  packPagesByCharBudget,
  runWithConcurrency,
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
  type PdfExtractionResult,
} from './gemini.ts';

export interface PipelineDeps {
  extractPdf: (buffer: Buffer) => Promise<PdfExtractionResult>;
  analyzeChunk: (chunkText: string) => Promise<AnalyticsPayload>;
  analyzeMultimodalPdf: (pdfBuffer: Buffer) => Promise<AnalyticsPayload>;
}

const defaultDeps: PipelineDeps = {
  extractPdf: extractPdfPages,
  analyzeChunk: generateInsightsFromAI,
  analyzeMultimodalPdf: analyzePdfMultimodalWithAI,
};

async function runWithRetries<T>(
  label: string,
  operation: () => Promise<T>,
): Promise<T> {
  const maxRetries = 3;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      if (attempt > 0) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
      }
      return await operation();
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      console.warn(`[${label}] Attempt ${attempt + 1} failed: ${lastError.message}`);
      if (
        lastError.message.includes('No Gemini API key') ||
        lastError.message.includes('API_KEY_INVALID') ||
        lastError.message.includes('exceeds the 20 MB')
      ) {
        throw lastError;
      }
    }
  }

  throw lastError ?? new Error(`${label} failed after ${maxRetries} retries.`);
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
      console.warn(
        `[Pipeline] Text extraction failed for ${docId}, falling back to multimodal PDF analysis:`,
        extractErr instanceof Error ? extractErr.message : String(extractErr),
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

      const multimodalResult = await runWithRetries('Multimodal PDF', () =>
        deps.analyzeMultimodalPdf(fileBuffer),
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
      const result = await runWithRetries(`Chunk #${idx + 1}`, () => deps.analyzeChunk(chunk));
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
    const message = err instanceof Error ? err.message : 'PDF analytics pipeline failed.';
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
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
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
    console.error('[API Error]', err.message);
    res.status(400).json({ detail: err.message || 'Invalid request.' });
  });

  return router;
}

export function createApp(deps: PipelineDeps = defaultDeps): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(deps));
  return app;
}
