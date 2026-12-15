import { GoogleGenAI, Type } from '@google/genai';
import { extractText } from 'unpdf';
import {
  classifyGeminiError,
  computeBackoffDelayMs,
  deduplicateGlossary,
  deduplicatePracticeQuestions,
  mergeMindMaps,
  resolveApiKeys,
  resolveModelChain,
  sanitizeErrorMessage,
  type AnalyticsPayload,
  type ExtractedPage,
} from './pipeline.ts';

const MAX_INLINE_PDF_BYTES = 20 * 1024 * 1024; // 20 MB limit for inlineData PDFs
const DEFAULT_MAX_ATTEMPTS_PER_MODEL = 3;
const DEFAULT_FAILOVER_BUDGET_MS = 45_000;

let rotatorCursor = 0;

export class FailoverExhaustedError extends Error {
  readonly exhaustedFailover = true;
  readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(sanitizeErrorMessage(message));
    this.name = 'FailoverExhaustedError';
    this.statusCode = statusCode;
  }
}

export interface GeminiCallOptions {
  label?: string;
  onStatus?: (stage: string) => void;
}

export interface KeyAndModelFailoverOptions extends GeminiCallOptions {
  keys?: string[];
  models?: string[];
  maxAttemptsPerModel?: number;
  totalBudgetMs?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  maxJitterMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  rng?: () => number;
  createClient?: (apiKey: string) => GoogleGenAI;
}

export interface FailoverAttemptMeta {
  keyIndex: number;
  modelIndex: number;
  attempt: number;
  model: string;
}

const SYSTEM_INSTRUCTION = `
You are an expert multi-disciplinary university professor and native bilingual scholar. Your job is to strictly analyze the entire provided document chunk or PDF at once and extract comprehensive, high-density academic data.

CRITICAL LANGUAGE SEPARATION RULE (ZERO-MIXING POLICY):
- DETECT THE DOMAIN LANGUAGE: Dynamic parsing pass to evaluate if the provided textbook input is predominantly in Hindi (Devanagari Script) or English.
- IF THE INPUT IS HINDI: The ENTIRE JSON response values ("summary", "key_points", "timeline_dates", "historians_quotes", "cheat_sheet", "flashcards", "practice_questions", "mind_map", and "glossary" text fields — keeping only the "difficulty" enum as "easy"|"medium"|"hard" and "category" enum as "concept"|"formula"|"law"|"person") MUST be generated in PURE DEVANAGARI HINDI (शुद्ध देवनागरी हिंदी). Do NOT use English alphabets, do NOT use Hinglish, and do NOT mix English characters inside Hindi strings. Translate technical terms into appropriate Hindi academic equivalents or transliterate them purely into Devnagari script (e.g., write 'एल्गोरिदम' instead of 'Algorithm').
- IF THE INPUT IS ENGLISH: Generate the entire payload values in pure English.

CONTEXT BRIDGE RULE:
- If a chunk starts with "[PRIOR PAGE CONTEXT — DO NOT SUMMARIZE]", use that snippet ONLY to resolve references/definitions that continue onto the first marked page of this chunk. Do NOT generate a page summary heading for the bridge context.

CRITICAL STRUCTURE & OUTPUT DIRECTION:
1. "summary" MUST contain individual, ultra-crisp bullet summaries for EACH and EVERY page identified by the '--- PAGE X ---' markers (or each visible page when reading a PDF directly).
   Format each page's summary strictly with:
   ### Page X Summary
   - [Sharp bullet point 1 covering core concept of that page]
   - [Sharp bullet point 2]
   - [Sharp bullet point 3]

   Separate each page summary block with two newlines. Do not group multiple pages under one heading.

2. "key_points" MUST be high-density, context-heavy deeper insights. Do NOT repeat or paraphrase lines already written in "summary". Extract micro-details, structural policies, causes, formulas, and foundational academic details.

3. "timeline_dates" MUST be an array of strings. For every date, year, or range found, include the event context alongside it.
   Strict Format Example (English): "1848 - Doctrine of Lapse introduced with the annexation of Satara."
   Strict Format Example (Hindi): "1848 - सतारा के विलय के साथ डॉक्ट्रिन ऑफ लैप्स की शुरुआत।"
   Do NOT output isolated years.

4. "historians_quotes" MUST be a single combined array grouping everything about who said what, book names, verbatim statements, acts, and text laws mentioned across the text.

5. "cheat_sheet" MUST be an array of high-yield, condensed reference points, core formulas, or high-weightage examination constants extracted from the document.

6. "flashcards" MUST be an array of structural objects containing explicit high-frequency 'question' and 'answer' pairs mapped directly from the academic core of the document.

7. "practice_questions" MUST be an array of 5 to 8 high-quality multiple-choice exam questions testing genuine conceptual understanding (not trivial word matching). Each object MUST contain:
   - "question": Clear, self-contained question stem.
   - "options": Exactly 4 distinct plausible answer choices.
   - "correct_index": 0-based integer index (0, 1, 2, or 3) pointing to the single correct option.
   - "explanation": Concise 1-2 sentence rationale explaining why the correct option is right and why key distractors are wrong.
   - "difficulty": One of "easy", "medium", or "hard" (spread across all three tiers).

8. "mind_map" MUST be a clean 3-level concept hierarchy for visual study:
   - Root "label" (2-5 words capturing the document or section theme) and concise 1-2 sentence "summary".
   - "branches": 3 to 6 core topic branches, each with a concise "label" (2-5 words), 1-2 sentence "summary", optional "page_ref" (e.g. "Page 02"), and 2 to 4 "leaves".
   - Each leaf MUST have a crisp "label" (2-5 words), 1-2 sentence "summary", and optional "page_ref".

9. "glossary" MUST be an array of 5 to 12 key terms, equations, laws/theorems, or notable historical/scientific figures from the text. Each item MUST have:
   - "term": Concise name or symbol.
   - "definition": Clear 1-2 sentence academic definition.
   - "category": Exactly one of "concept", "formula", "law", or "person".
   - "page_ref": Optional page reference (e.g. "Page 03").
`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    key_points: { type: Type.ARRAY, items: { type: Type.STRING } },
    timeline_dates: { type: Type.ARRAY, items: { type: Type.STRING } },
    historians_quotes: { type: Type.ARRAY, items: { type: Type.STRING } },
    cheat_sheet: { type: Type.ARRAY, items: { type: Type.STRING } },
    flashcards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          answer: { type: Type.STRING },
        },
        required: ['question', 'answer'],
      },
    },
    practice_questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          options: { type: Type.ARRAY, items: { type: Type.STRING } },
          correct_index: { type: Type.INTEGER },
          explanation: { type: Type.STRING },
          difficulty: { type: Type.STRING },
        },
        required: ['question', 'options', 'correct_index', 'explanation', 'difficulty'],
      },
    },
    mind_map: {
      type: Type.OBJECT,
      properties: {
        label: { type: Type.STRING },
        summary: { type: Type.STRING },
        branches: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING },
              summary: { type: Type.STRING },
              page_ref: { type: Type.STRING },
              leaves: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    summary: { type: Type.STRING },
                    page_ref: { type: Type.STRING },
                  },
                  required: ['label', 'summary'],
                },
              },
            },
            required: ['label', 'summary', 'leaves'],
          },
        },
      },
      required: ['label', 'summary', 'branches'],
    },
    glossary: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          term: { type: Type.STRING },
          definition: { type: Type.STRING },
          category: { type: Type.STRING },
          page_ref: { type: Type.STRING },
        },
        required: ['term', 'definition', 'category'],
      },
    },
  },
  required: [
    'summary',
    'key_points',
    'timeline_dates',
    'historians_quotes',
    'cheat_sheet',
    'flashcards',
    'practice_questions',
    'mind_map',
    'glossary',
  ],
};

export interface PdfExtractionResult {
  pages: ExtractedPage[];
  totalPages: number;
}

export async function extractPdfPages(buffer: Buffer): Promise<PdfExtractionResult> {
  const result = await extractText(new Uint8Array(buffer), { mergePages: false });
  const rawPages = Array.isArray(result.text) ? result.text : [String(result.text || '')];
  const totalPages = typeof result.totalPages === 'number' ? result.totalPages : rawPages.length;
  const pages: ExtractedPage[] = [];

  rawPages.forEach((rawText, index) => {
    const cleaned = String(rawText || '').trim();
    if (cleaned) {
      pages.push({
        page_num: index + 1,
        text: cleaned,
      });
    }
  });

  return { pages, totalPages };
}

export async function extractTextFromPdfBuffer(buffer: Buffer): Promise<ExtractedPage[]> {
  const { pages } = await extractPdfPages(buffer);
  return pages;
}

function normalizePayload(rawText: string): AnalyticsPayload {
  const parsed = JSON.parse(rawText.trim()) as Partial<AnalyticsPayload>;
  return {
    summary: typeof parsed.summary === 'string' ? parsed.summary : '',
    key_points: Array.isArray(parsed.key_points) ? parsed.key_points : [],
    timeline_dates: Array.isArray(parsed.timeline_dates) ? parsed.timeline_dates : [],
    historians_quotes: Array.isArray(parsed.historians_quotes) ? parsed.historians_quotes : [],
    cheat_sheet: Array.isArray(parsed.cheat_sheet) ? parsed.cheat_sheet : [],
    flashcards: Array.isArray(parsed.flashcards) ? parsed.flashcards : [],
    practice_questions: Array.isArray(parsed.practice_questions)
      ? deduplicatePracticeQuestions(parsed.practice_questions)
      : [],
    mind_map: mergeMindMaps(parsed.mind_map ? [parsed.mind_map] : []),
    glossary: Array.isArray(parsed.glossary) ? deduplicateGlossary(parsed.glossary) : [],
  };
}

function defaultCreateClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes a Gemini generation call across rotated API keys and the configured
 * primary -> fallback model chain with exponential backoff + random jitter on
 * transient 503 UNAVAILABLE and 429 RESOURCE_EXHAUSTED spikes.
 */
export async function runWithKeyAndModelFailover(
  runner: (ai: GoogleGenAI, model: string, meta: FailoverAttemptMeta) => Promise<string | undefined>,
  options: KeyAndModelFailoverOptions = {},
): Promise<AnalyticsPayload> {
  const activeKeys = options.keys ?? resolveApiKeys(process.env);
  if (activeKeys.length === 0) {
    throw new Error(
      'No Gemini API key is configured on the server. Please verify your GEMINI_API_KEY secret in Settings > Secrets.',
    );
  }

  const activeModels = options.models ?? resolveModelChain(process.env);
  if (activeModels.length === 0) {
    throw new Error('No Gemini model is configured on the server.');
  }

  const maxAttemptsPerModel = Math.max(1, options.maxAttemptsPerModel ?? DEFAULT_MAX_ATTEMPTS_PER_MODEL);
  const totalBudgetMs = Math.max(1000, options.totalBudgetMs ?? DEFAULT_FAILOVER_BUDGET_MS);
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const rng = options.rng ?? Math.random;
  const createClient = options.createClient ?? defaultCreateClient;
  const labelPrefix = options.label ? ` [${options.label}]` : '';

  const startTime = now();
  const deadKeyIndexes = new Set<number>();
  let lastErrorMessage = 'All configured Gemini API keys failed to generate insights.';
  let lastStatusCode: number | undefined;

  for (let modelIndex = 0; modelIndex < activeModels.length; modelIndex++) {
    const model = activeModels[modelIndex];

    if (modelIndex > 0) {
      const remainingBeforeFallback = totalBudgetMs - (now() - startTime);
      if (remainingBeforeFallback <= 0) {
        console.warn(
          `[API Rotator]${labelPrefix} Retry budget exhausted before fallback model "${model}".`,
        );
        break;
      }
      console.warn(
        `[API Rotator]${labelPrefix} Primary model "${activeModels[modelIndex - 1]}" failed repeatedly; falling back to "${model}".`,
      );
      options.onStatus?.(
        `High demand on primary AI model — switching to backup model (${model})...`,
      );
    }

    let skipToFallbackModel = false;

    for (let round = 0; round < maxAttemptsPerModel; round++) {
      if (now() - startTime >= totalBudgetMs) {
        console.warn(
          `[API Rotator]${labelPrefix} Time budget (${totalBudgetMs}ms) reached on model "${model}".`,
        );
        break;
      }

      const startKeyIdx = rotatorCursor % activeKeys.length;
      const orderedKeyIndices: number[] = [];
      for (let offset = 0; offset < activeKeys.length; offset++) {
        const idx = (startKeyIdx + offset) % activeKeys.length;
        if (!deadKeyIndexes.has(idx)) {
          orderedKeyIndices.push(idx);
        }
      }

      if (orderedKeyIndices.length === 0) {
        throw new FailoverExhaustedError(
          'All configured Gemini API keys were rejected (API key invalid or permission denied). Please check your GEMINI_API_KEY configuration.',
          403,
        );
      }

      let roundSawTransient = false;

      for (let pos = 0; pos < orderedKeyIndices.length; pos++) {
        const keyIndex = orderedKeyIndices[pos];
        const apiKey = activeKeys[keyIndex];

        try {
          const ai = createClient(apiKey);
          const responseText = await runner(ai, model, {
            keyIndex,
            modelIndex,
            attempt: round + 1,
            model,
          });
          if (!responseText || !responseText.trim()) {
            throw new Error('Gemini returned an empty response payload.');
          }

          rotatorCursor = (keyIndex + 1) % activeKeys.length;
          return normalizePayload(responseText);
        } catch (err) {
          const classified = classifyGeminiError(err);
          lastErrorMessage = classified.summary;
          lastStatusCode = classified.code;

          console.warn(
            `[API Rotator]${labelPrefix} model=${model} Key #${keyIndex + 1}/${activeKeys.length} attempt=${round + 1}/${maxAttemptsPerModel} failed — ${classified.summary}`,
          );

          // Advance cursor so subsequent attempts / concurrent chunks don't stick on a failing key
          rotatorCursor = (keyIndex + 1) % activeKeys.length;

          if (classified.isAuthError) {
            deadKeyIndexes.add(keyIndex);
            continue;
          }

          if (classified.isNonRetryable) {
            throw new FailoverExhaustedError(classified.summary, classified.code);
          }

          if (classified.isModelNotFound) {
            skipToFallbackModel = true;
            break;
          }

          if (classified.isTransient) {
            roundSawTransient = true;
            const hasMoreKeysInRound = pos < orderedKeyIndices.length - 1;
            if (hasMoreKeysInRound) {
              // Brief jittered pause before rotating to the next key on transient spikes
              const keySwitchDelay = Math.round(150 + Math.max(0, Math.min(1, rng())) * 200);
              const remainingMs = totalBudgetMs - (now() - startTime);
              if (remainingMs > keySwitchDelay + 100) {
                await sleep(keySwitchDelay);
              }
            }
          }
        }
      }

      if (skipToFallbackModel) {
        break;
      }

      const hasMoreRounds = round < maxAttemptsPerModel - 1;
      if (hasMoreRounds) {
        const remainingMs = totalBudgetMs - (now() - startTime);
        if (remainingMs <= 250) {
          break;
        }

        const rawDelayMs = computeBackoffDelayMs(round, {
          baseDelayMs: options.baseDelayMs ?? 1500,
          maxDelayMs: options.maxDelayMs ?? 12_000,
          maxJitterMs: options.maxJitterMs ?? 400,
          rng,
        });
        const boundedDelayMs = Math.min(rawDelayMs, Math.max(0, remainingMs - 100));

        if (boundedDelayMs > 0) {
          console.warn(
            `[API Rotator]${labelPrefix} model=${model} backing off ${boundedDelayMs}ms before attempt ${round + 2}/${maxAttemptsPerModel}.`,
          );
          if (roundSawTransient) {
            options.onStatus?.(
              `Gemini AI temporarily busy — retrying (${round + 2}/${maxAttemptsPerModel})...`,
            );
          }
          await sleep(boundedDelayMs);
        }
      }
    }
  }

  throw new FailoverExhaustedError(
    `Gemini AI could not complete analysis after key rotation and model fallback (${lastErrorMessage}).`,
    lastStatusCode,
  );
}

export async function generateInsightsFromAI(
  chunkText: string,
  options?: GeminiCallOptions,
): Promise<AnalyticsPayload> {
  if (!chunkText.trim()) {
    throw new Error('Cannot analyze an empty document chunk.');
  }

  return runWithKeyAndModelFailover(async (ai, model) => {
    const response = await ai.models.generateContent({
      model,
      contents: `Completely process this textbook data chunk and populate the comprehensive structured schema including practice_questions, mind_map, and glossary:\n\n${chunkText}`,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    });
    return response.text;
  }, options);
}

export async function analyzePdfMultimodalWithAI(
  pdfBuffer: Buffer,
  options?: GeminiCallOptions,
): Promise<AnalyticsPayload> {
  if (!pdfBuffer || pdfBuffer.length === 0) {
    throw new Error('Cannot analyze an empty PDF buffer.');
  }
  if (pdfBuffer.length > MAX_INLINE_PDF_BYTES) {
    throw new Error(
      'This scanned PDF exceeds the 20 MB direct visual analysis limit. Please split it into smaller chapters or upload a text-layer PDF.',
    );
  }

  const base64Pdf = pdfBuffer.toString('base64');

  return runWithKeyAndModelFailover(async (ai, model) => {
    const response = await ai.models.generateContent({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'application/pdf',
              data: base64Pdf,
            },
          },
          {
            text: 'Analyze every page of this PDF visually (including scanned pages, diagrams, tables, and mathematical equations) and populate the comprehensive structured schema including practice_questions, mind_map, and glossary.',
          },
        ],
      },
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    });
    return response.text;
  }, options);
}
