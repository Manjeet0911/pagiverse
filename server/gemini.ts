import { GoogleGenAI, Type } from '@google/genai';
import { extractText } from 'unpdf';
import {
  buildSmartModelChain,
  classifyGeminiError,
  computeBackoffDelayMs,
  deduplicateFlashcards,
  deduplicateGlossary,
  deduplicatePracticeQuestions,
  extractJsonObjectString,
  GROQ_CHAT_COMPLETIONS_URL,
  mergeMindMaps,
  normalizeModelId,
  resolveApiKeys,
  resolveGroqApiKeys,
  resolveGroqModelChain,
  sanitizeErrorMessage,
  type AnalyticsPayload,
  type DiscoveredModelEntry,
  type ExtractedPage,
} from './pipeline.ts';

const MAX_INLINE_PDF_BYTES = 20 * 1024 * 1024; // 20 MB limit for inlineData PDFs
const DEFAULT_MAX_ATTEMPTS_PER_MODEL = 2;
const DEFAULT_FAILOVER_BUDGET_MS = 45_000;
const DEFAULT_GEMINI_STAGE_WITH_GROQ_BUDGET_MS = 30_000;
const DEFAULT_GROQ_STAGE_BUDGET_MS = 25_000;
const DEFAULT_GROQ_REQUEST_TIMEOUT_MS = 22_000;
const DEFAULT_DISCOVERY_TIMEOUT_PER_KEY_MS = 5_000;
const DEFAULT_DISCOVERY_BUDGET_MS = 10_000;
export const MODEL_DISCOVERY_TTL_MS = 12 * 60 * 1000; // 12 minutes cache TTL
const UNAVAILABLE_MODEL_TTL_MS = 15 * 60 * 1000; // 15 minutes 404 eviction TTL

let rotatorCursor = 0;
let groqRotatorCursor = 0;

interface ModelDiscoveryCacheState {
  discovered: DiscoveredModelEntry[];
  fetchedAt: number;
  hasSucceeded: boolean;
  inFlight: Promise<string[]> | null;
}

const discoveryCache: ModelDiscoveryCacheState = {
  discovered: [],
  fetchedAt: 0,
  hasSucceeded: false,
  inFlight: null,
};

// Map<normalizedModelId, expiresAtEpochMs>
const unavailableModelsCache = new Map<string, number>();

export function markModelUnavailable(
  modelId: string,
  ttlMs = UNAVAILABLE_MODEL_TTL_MS,
  nowFn: () => number = Date.now,
): void {
  const norm = normalizeModelId(modelId);
  if (!norm) return;
  unavailableModelsCache.set(norm, nowFn() + Math.max(1000, ttlMs));
}

export function getUnavailableModelIds(nowFn: () => number = Date.now): Set<string> {
  const now = nowFn();
  const active = new Set<string>();
  for (const [id, expiresAt] of unavailableModelsCache.entries()) {
    if (expiresAt > now) {
      active.add(id);
    } else {
      unavailableModelsCache.delete(id);
    }
  }
  return active;
}

export function resetModelDiscoveryCache(): void {
  discoveryCache.discovered = [];
  discoveryCache.fetchedAt = 0;
  discoveryCache.hasSucceeded = false;
  discoveryCache.inFlight = null;
  unavailableModelsCache.clear();
}

export interface DiscoverModelsOptions {
  keys?: string[];
  env?: Record<string, string | undefined>;
  forceRefresh?: boolean;
  ttlMs?: number;
  timeoutPerKeyMs?: number;
  discoveryBudgetMs?: number;
  now?: () => number;
  createClient?: (apiKey: string) => GoogleGenAI;
  listModels?: (ai: GoogleGenAI) => Promise<DiscoveredModelEntry[]>;
  logOnResolve?: boolean;
}

function withBoundedTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  const safeTimeout = Math.max(50, timeoutMs);
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, safeTimeout);

    promise.then(
      (value) => {
        if (timer) clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        if (timer) clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function defaultListModels(ai: GoogleGenAI): Promise<DiscoveredModelEntry[]> {
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  const entries: DiscoveredModelEntry[] = [];
  for await (const model of pager) {
    if (model && typeof model === 'object') {
      entries.push({
        name: model.name,
        displayName: model.displayName,
        supportedActions: model.supportedActions,
      });
    }
  }
  return entries;
}

/**
 * Queries Gemini `models.list()` using configured API keys (cached in memory with TTL)
 * and builds the prioritized candidate model chain for `generateContent`.
 */
export async function discoverAvailableModels(
  options: DiscoverModelsOptions = {},
): Promise<string[]> {
  const env = options.env ?? process.env;
  const nowFn = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? MODEL_DISCOVERY_TTL_MS;
  const unavailable = getUnavailableModelIds(nowFn);

  const cacheFresh =
    !options.forceRefresh &&
    discoveryCache.fetchedAt > 0 &&
    nowFn() - discoveryCache.fetchedAt < ttlMs;

  if (cacheFresh) {
    return buildSmartModelChain({
      env,
      discoveredModels: discoveryCache.discovered,
      unavailableModels: unavailable,
    });
  }

  if (!options.forceRefresh && discoveryCache.inFlight) {
    return discoveryCache.inFlight;
  }

  const refreshPromise = (async (): Promise<string[]> => {
    const activeKeys = options.keys ?? resolveApiKeys(env);
    const createClient = options.createClient ?? defaultCreateClient;
    const listModels = options.listModels ?? defaultListModels;
    const timeoutPerKeyMs = Math.max(
      50,
      options.timeoutPerKeyMs ?? DEFAULT_DISCOVERY_TIMEOUT_PER_KEY_MS,
    );
    const discoveryBudgetMs = Math.max(
      timeoutPerKeyMs,
      options.discoveryBudgetMs ?? DEFAULT_DISCOVERY_BUDGET_MS,
    );
    const discoveryStartMs = nowFn();

    let discovered: DiscoveredModelEntry[] = [];
    let succeeded = false;

    if (activeKeys.length > 0) {
      for (let i = 0; i < activeKeys.length; i++) {
        const remainingBudgetMs = discoveryBudgetMs - (nowFn() - discoveryStartMs);
        if (remainingBudgetMs <= 50) {
          console.warn(
            `[Gemini Models] Discovery time budget (${discoveryBudgetMs}ms) reached; using fallback defaults.`,
          );
          break;
        }

        const effectiveTimeoutMs = Math.min(timeoutPerKeyMs, remainingBudgetMs);
        try {
          const ai = createClient(activeKeys[i]);
          discovered = await withBoundedTimeout(
            listModels(ai),
            effectiveTimeoutMs,
            `DEADLINE_EXCEEDED: models.list() timed out after ${effectiveTimeoutMs}ms`,
          );
          succeeded = true;
          break;
        } catch (err) {
          const classified = classifyGeminiError(err);
          console.warn(
            `[Gemini Models] models.list() failed on Key #${i + 1}/${activeKeys.length} — ${classified.summary}`,
          );
        }
      }
    }

    if (succeeded) {
      discoveryCache.discovered = discovered;
      discoveryCache.fetchedAt = nowFn();
      discoveryCache.hasSucceeded = true;
    } else if (discoveryCache.hasSucceeded) {
      // Retain last known good discovery briefly while still marking refresh attempt time
      discoveryCache.fetchedAt = nowFn() - Math.floor(ttlMs * 0.75);
    } else {
      // Brief negative-cache window (~60s) so consecutive chunks don't spam unreachable models.list()
      discoveryCache.fetchedAt = nowFn() - Math.max(0, ttlMs - 60_000);
    }

    const activeChain = buildSmartModelChain({
      env,
      discoveredModels: discoveryCache.discovered,
      unavailableModels: getUnavailableModelIds(nowFn),
    });

    if (options.logOnResolve !== false) {
      const sourceLabel = succeeded
        ? `discovered ${discovered.length} models`
        : 'fallback defaults';
      console.log(
        `[Gemini Models] Active chain (${sourceLabel}): ${activeChain.join(' -> ')}`,
      );
    }

    return activeChain;
  })();

  discoveryCache.inFlight = refreshPromise;
  try {
    return await refreshPromise;
  } finally {
    if (discoveryCache.inFlight === refreshPromise) {
      discoveryCache.inFlight = null;
    }
  }
}

/**
 * Warms the Gemini model discovery cache on server startup and logs the active chain
 * without blocking HTTP server startup if no keys are configured or the API is briefly busy.
 */
export async function initializeGeminiModels(): Promise<string[]> {
  const keys = resolveApiKeys(process.env);
  const groqKeys = resolveGroqApiKeys(process.env);
  const groqModels = resolveGroqModelChain(process.env);

  if (groqKeys.length > 0) {
    console.log(
      `[AI Providers] Groq fallback enabled (${groqKeys.length} key(s), model chain: ${groqModels.join(' -> ')})`,
    );
  }

  if (keys.length === 0) {
    const fallbackChain = buildSmartModelChain({ env: process.env });
    console.log(
      `[Gemini Models] Active chain (no Gemini API keys configured yet): ${fallbackChain.join(' -> ')}`,
    );
    return fallbackChain;
  }

  return discoverAvailableModels({
    keys,
    env: process.env,
    forceRefresh: true,
    logOnResolve: true,
  });
}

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
  perModelBudgetMs?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  maxJitterMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  rng?: () => number;
  createClient?: (apiKey: string) => GoogleGenAI;
}

export interface GroqCallOptions extends GeminiCallOptions {
  keys?: string[];
  models?: string[];
  env?: Record<string, string | undefined>;
  maxAttemptsPerModel?: number;
  totalBudgetMs?: number;
  requestTimeoutMs?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  maxJitterMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  rng?: () => number;
  fetchFn?: typeof fetch;
}

export interface MultiProviderFailoverOptions extends GeminiCallOptions {
  env?: Record<string, string | undefined>;
  geminiKeys?: string[];
  geminiModels?: string[];
  groqKeys?: string[];
  groqModels?: string[];
  geminiOptions?: Omit<KeyAndModelFailoverOptions, 'keys' | 'models' | 'label' | 'onStatus'>;
  groqOptions?: Omit<GroqCallOptions, 'keys' | 'models' | 'env' | 'label' | 'onStatus'>;
  geminiRunner?: (ai: GoogleGenAI, model: string, meta: FailoverAttemptMeta) => Promise<string | undefined>;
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

const GROQ_JSON_SCHEMA_GUIDE = `
STRICT JSON OUTPUT CONTRACT (REQUIRED):
Return ONLY a single valid JSON object (no markdown fences, no commentary) with ALL of these exact top-level keys:
{
  "summary": "### Page 1 Summary\\n- bullet 1\\n- bullet 2",
  "key_points": ["string"],
  "timeline_dates": ["YYYY - event context"],
  "historians_quotes": ["string"],
  "cheat_sheet": ["string"],
  "flashcards": [{ "question": "string", "answer": "string" }],
  "practice_questions": [
    {
      "question": "string",
      "options": ["A", "B", "C", "D"],
      "correct_index": 0,
      "explanation": "string",
      "difficulty": "easy"
    }
  ],
  "mind_map": {
    "label": "string",
    "summary": "string",
    "branches": [
      {
        "label": "string",
        "summary": "string",
        "page_ref": "Page 01",
        "leaves": [
          { "label": "string", "summary": "string", "page_ref": "Page 01" }
        ]
      }
    ]
  },
  "glossary": [
    {
      "term": "string",
      "definition": "string",
      "category": "concept",
      "page_ref": "Page 01"
    }
  ]
}
`;

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
}

function normalizePayload(rawText: string): AnalyticsPayload {
  const jsonText = extractJsonObjectString(rawText);
  const parsed = JSON.parse(jsonText) as Partial<AnalyticsPayload>;
  return {
    summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
    key_points: toStringArray(parsed.key_points),
    timeline_dates: toStringArray(parsed.timeline_dates),
    historians_quotes: toStringArray(parsed.historians_quotes),
    cheat_sheet: toStringArray(parsed.cheat_sheet),
    flashcards: Array.isArray(parsed.flashcards) ? deduplicateFlashcards(parsed.flashcards) : [],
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

  const now = options.now ?? Date.now;
  const unavailableAtStart = getUnavailableModelIds(now);
  const rawModels = options.models
    ? options.models.map((m) => normalizeModelId(m)).filter(Boolean)
    : await discoverAvailableModels({
        keys: activeKeys,
        now,
        createClient: options.createClient,
        logOnResolve: false,
      });

  const activeModels = rawModels.filter((m) => !unavailableAtStart.has(m));
  if (activeModels.length === 0) {
    throw new Error('No available Gemini models remain in the configured fallback chain.');
  }

  const maxAttemptsPerModel = Math.max(1, options.maxAttemptsPerModel ?? DEFAULT_MAX_ATTEMPTS_PER_MODEL);
  const totalBudgetMs = Math.max(1000, options.totalBudgetMs ?? DEFAULT_FAILOVER_BUDGET_MS);
  const perModelBudgetMs =
    options.perModelBudgetMs ??
    (activeModels.length > 1
      ? Math.max(8_000, Math.floor(totalBudgetMs / Math.min(activeModels.length, 4)))
      : totalBudgetMs);
  const baseDelayMs = options.baseDelayMs ?? 750;
  const maxDelayMs = options.maxDelayMs ?? 3_000;
  const maxJitterMs = options.maxJitterMs ?? 300;
  const sleep = options.sleep ?? defaultSleep;
  const rng = options.rng ?? Math.random;
  const createClient = options.createClient ?? defaultCreateClient;
  const labelPrefix = options.label ? ` [${options.label}]` : '';

  const startTime = now();
  const deadKeyIndexes = new Set<number>();
  let lastErrorMessage = 'All configured Gemini API keys failed to generate insights.';
  let lastStatusCode: number | undefined;

  for (let modelIndex = 0; modelIndex < activeModels.length; modelIndex++) {
    const model = activeModels[modelIndex];
    const modelStartTime = now();

    // Skip if another concurrent chunk just marked this model 404 unavailable
    if (getUnavailableModelIds(now).has(model)) {
      continue;
    }

    if (modelIndex > 0) {
      const remainingBeforeFallback = totalBudgetMs - (now() - startTime);
      if (remainingBeforeFallback <= 0) {
        console.warn(
          `[API Rotator]${labelPrefix} Retry budget exhausted before fallback model "${model}".`,
        );
        break;
      }
      console.warn(
        `[API Rotator]${labelPrefix} Switching from "${activeModels[modelIndex - 1]}" to fallback model "${model}".`,
      );
      options.onStatus?.(
        sanitizeErrorMessage(`Switching to available backup AI model (${model})...`),
      );
    }

    let skipToFallbackModel = false;

    for (let round = 0; round < maxAttemptsPerModel; round++) {
      const totalElapsed = now() - startTime;
      const modelElapsed = now() - modelStartTime;
      if (totalElapsed >= totalBudgetMs) {
        console.warn(
          `[API Rotator]${labelPrefix} Time budget (${totalBudgetMs}ms) reached on model "${model}".`,
        );
        break;
      }
      if (activeModels.length > 1 && modelElapsed >= perModelBudgetMs) {
        console.warn(
          `[API Rotator]${labelPrefix} Per-model budget (${perModelBudgetMs}ms) reached on "${model}"; advancing to next model.`,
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
            markModelUnavailable(model, UNAVAILABLE_MODEL_TTL_MS, now);
            console.warn(
              `[API Rotator]${labelPrefix} Marked model "${model}" unavailable (404 NOT_FOUND); moving immediately to next candidate.`,
            );
            skipToFallbackModel = true;
            break;
          }

          if (classified.isTransient) {
            roundSawTransient = true;
            const hasMoreKeysInRound = pos < orderedKeyIndices.length - 1;
            if (hasMoreKeysInRound) {
              // Brief jittered pause before rotating to the next key on transient spikes
              const keySwitchDelay = Math.round(150 + Math.max(0, Math.min(1, rng())) * 200);
              const remainingMs = Math.min(
                totalBudgetMs - (now() - startTime),
                activeModels.length > 1 ? perModelBudgetMs - (now() - modelStartTime) : totalBudgetMs,
              );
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
        const remainingTotalMs = totalBudgetMs - (now() - startTime);
        const remainingModelMs =
          activeModels.length > 1 ? perModelBudgetMs - (now() - modelStartTime) : remainingTotalMs;
        const remainingMs = Math.min(remainingTotalMs, remainingModelMs);
        if (remainingMs <= 250) {
          break;
        }

        const rawDelayMs = computeBackoffDelayMs(round, {
          baseDelayMs,
          maxDelayMs,
          maxJitterMs,
          rng,
        });
        const boundedDelayMs = Math.min(rawDelayMs, Math.max(0, remainingMs - 100));

        if (boundedDelayMs > 0) {
          console.warn(
            `[API Rotator]${labelPrefix} model=${model} backing off ${boundedDelayMs}ms before attempt ${round + 2}/${maxAttemptsPerModel}.`,
          );
          if (roundSawTransient) {
            options.onStatus?.(
              sanitizeErrorMessage(
                `Gemini AI temporarily busy — retrying (${round + 2}/${maxAttemptsPerModel})...`,
              ),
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

/**
 * Fallback structured study-kit generator powered by Groq's OpenAI-compatible
 * Chat Completions API (`llama-3.3-70b-versatile` by default), returning the exact
 * same normalized `AnalyticsPayload` expected by `server/pipeline.ts` and the frontend.
 */
export async function generateInsightsWithGroq(
  chunkText: string,
  options: GroqCallOptions = {},
): Promise<AnalyticsPayload> {
  if (!chunkText.trim()) {
    throw new Error('Cannot analyze an empty document chunk.');
  }

  const env = options.env ?? process.env;
  const activeKeys = options.keys ?? resolveGroqApiKeys(env);
  if (activeKeys.length === 0) {
    throw new FailoverExhaustedError('GROQ_API_KEY is not configured on the server.', 401);
  }

  const activeModels =
    options.models && options.models.length > 0
      ? options.models.map((m) => String(m).trim()).filter(Boolean)
      : resolveGroqModelChain(env);
  if (activeModels.length === 0) {
    throw new FailoverExhaustedError('No Groq model is configured on the server.', 400);
  }

  const maxAttemptsPerModel = Math.max(1, options.maxAttemptsPerModel ?? 2);
  const totalBudgetMs = Math.max(1000, options.totalBudgetMs ?? DEFAULT_GROQ_STAGE_BUDGET_MS);
  const requestTimeoutMs = Math.max(1000, options.requestTimeoutMs ?? DEFAULT_GROQ_REQUEST_TIMEOUT_MS);
  const baseDelayMs = options.baseDelayMs ?? 750;
  const maxDelayMs = options.maxDelayMs ?? 3_000;
  const maxJitterMs = options.maxJitterMs ?? 300;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const rng = options.rng ?? Math.random;
  const fetchFn = options.fetchFn ?? fetch;
  const labelPrefix = options.label ? ` [${options.label}]` : '';

  const startTime = now();
  const deadKeyIndexes = new Set<number>();
  let lastErrorMessage = 'Groq fallback failed to generate structured insights.';
  let lastStatusCode: number | undefined;

  for (let modelIndex = 0; modelIndex < activeModels.length; modelIndex++) {
    const model = activeModels[modelIndex];
    let skipToNextModel = false;

    for (let round = 0; round < maxAttemptsPerModel; round++) {
      if (now() - startTime >= totalBudgetMs) {
        break;
      }

      const startKeyIdx = groqRotatorCursor % activeKeys.length;
      const orderedKeyIndices: number[] = [];
      for (let offset = 0; offset < activeKeys.length; offset++) {
        const idx = (startKeyIdx + offset) % activeKeys.length;
        if (!deadKeyIndexes.has(idx)) {
          orderedKeyIndices.push(idx);
        }
      }

      if (orderedKeyIndices.length === 0) {
        throw new FailoverExhaustedError(
          'All configured Groq API keys were rejected (invalid key or permission denied).',
          401,
        );
      }

      for (let pos = 0; pos < orderedKeyIndices.length; pos++) {
        const keyIndex = orderedKeyIndices[pos];
        const apiKey = activeKeys[keyIndex];
        const remainingMs = totalBudgetMs - (now() - startTime);
        if (remainingMs <= 200) break;

        const effectiveTimeoutMs = Math.min(requestTimeoutMs, remainingMs);
        const controller = new AbortController();
        const abortTimer = setTimeout(() => controller.abort(), effectiveTimeoutMs);

        try {
          const response = await fetchFn(GROQ_CHAT_COMPLETIONS_URL, {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              temperature: 0.2,
              response_format: { type: 'json_object' },
              messages: [
                {
                  role: 'system',
                  content: `${SYSTEM_INSTRUCTION.trim()}\n\n${GROQ_JSON_SCHEMA_GUIDE.trim()}`,
                },
                {
                  role: 'user',
                  content: `Completely process this textbook data chunk and return ONLY a single valid JSON object matching the schema (summary, key_points, timeline_dates, historians_quotes, cheat_sheet, flashcards, practice_questions, mind_map, glossary):\n\n${chunkText}`,
                },
              ],
            }),
          });

          if (!response.ok) {
            const rawBody = await response.text().catch(() => '');
            const safeBody = sanitizeErrorMessage(rawBody, activeKeys);
            const httpErr = Object.assign(
              new Error(`HTTP ${response.status}: ${safeBody || response.statusText}`),
              { status: response.status },
            );
            throw httpErr;
          }

          const body = (await response.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = body?.choices?.[0]?.message?.content;
          if (!content || !content.trim()) {
            throw new Error('Groq returned an empty response payload.');
          }

          groqRotatorCursor = (keyIndex + 1) % activeKeys.length;
          return normalizePayload(content);
        } catch (err) {
          const classified = classifyGeminiError(err);
          lastErrorMessage = sanitizeErrorMessage(classified.summary, activeKeys);
          lastStatusCode = classified.code;

          console.warn(
            `[Groq Fallback]${labelPrefix} model=${model} Key #${keyIndex + 1}/${activeKeys.length} attempt=${round + 1}/${maxAttemptsPerModel} failed — ${lastErrorMessage}`,
          );

          groqRotatorCursor = (keyIndex + 1) % activeKeys.length;

          if (classified.isAuthError) {
            deadKeyIndexes.add(keyIndex);
            continue;
          }

          if (classified.isModelNotFound) {
            skipToNextModel = true;
            break;
          }

          if (classified.isTransient && pos < orderedKeyIndices.length - 1) {
            const keySwitchDelay = Math.round(150 + Math.max(0, Math.min(1, rng())) * 200);
            if (totalBudgetMs - (now() - startTime) > keySwitchDelay + 100) {
              await sleep(keySwitchDelay);
            }
          }
        } finally {
          clearTimeout(abortTimer);
        }
      }

      if (skipToNextModel) {
        break;
      }

      if (round < maxAttemptsPerModel - 1) {
        const remainingMs = totalBudgetMs - (now() - startTime);
        if (remainingMs <= 250) break;

        const rawDelayMs = computeBackoffDelayMs(round, {
          baseDelayMs,
          maxDelayMs,
          maxJitterMs,
          rng,
        });
        const boundedDelayMs = Math.min(rawDelayMs, Math.max(0, remainingMs - 100));
        if (boundedDelayMs > 0) {
          console.warn(
            `[Groq Fallback]${labelPrefix} model=${model} backing off ${boundedDelayMs}ms before attempt ${round + 2}/${maxAttemptsPerModel}.`,
          );
          await sleep(boundedDelayMs);
        }
      }
    }
  }

  throw new FailoverExhaustedError(
    `Groq fallback could not complete analysis (${lastErrorMessage}).`,
    lastStatusCode,
  );
}

/**
 * Unified Multi-Provider AI Router:
 * Stage 1: Gemini discovered/configured model chain with multi-key rotation & bounded per-model backoff.
 * Stage 2: Groq structured JSON fallback (`GROQ_API_KEY` + `GROQ_MODEL || 'llama-3.3-70b-versatile'`)
 *          whenever Gemini hits 503/429 spikes, fails across the chain, or has no Gemini keys configured.
 */
export async function runWithMultiProviderFailover(
  chunkText: string,
  options: MultiProviderFailoverOptions = {},
): Promise<AnalyticsPayload> {
  if (!chunkText.trim()) {
    throw new Error('Cannot analyze an empty document chunk.');
  }

  const env = options.env ?? process.env;
  const geminiKeys = options.geminiKeys ?? resolveApiKeys(env);
  const groqKeys = options.groqKeys ?? resolveGroqApiKeys(env);
  const groqModels = options.groqModels ?? resolveGroqModelChain(env);
  const labelPrefix = options.label ? ` [${options.label}]` : '';

  if (geminiKeys.length === 0 && groqKeys.length === 0) {
    throw new FailoverExhaustedError(
      'No AI API key is configured on the server. Please configure GEMINI_API_KEY (or GROQ_API_KEY) in environment settings.',
      401,
    );
  }

  let geminiError: unknown = null;

  if (geminiKeys.length > 0) {
    const geminiRunner =
      options.geminiRunner ??
      (async (ai: GoogleGenAI, model: string) => {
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
      });

    try {
      return await runWithKeyAndModelFailover(geminiRunner, {
        ...options.geminiOptions,
        keys: geminiKeys,
        models: options.geminiModels,
        totalBudgetMs:
          options.geminiOptions?.totalBudgetMs ??
          (groqKeys.length > 0
            ? DEFAULT_GEMINI_STAGE_WITH_GROQ_BUDGET_MS
            : DEFAULT_FAILOVER_BUDGET_MS),
        label: options.label,
        onStatus: options.onStatus,
      });
    } catch (err) {
      geminiError = err;
      const safeGeminiMsg = sanitizeErrorMessage(
        err instanceof Error ? err.message : String(err),
        [...geminiKeys, ...groqKeys],
      );

      if (groqKeys.length === 0) {
        if (err instanceof FailoverExhaustedError) {
          throw err;
        }
        throw new FailoverExhaustedError(safeGeminiMsg);
      }

      const fallbackModelName = groqModels[0] || 'llama-3.3-70b-versatile';
      console.warn(
        `[AI Router]${labelPrefix} Gemini chain exhausted (${safeGeminiMsg}); failing over to Groq (${fallbackModelName}).`,
      );
      options.onStatus?.(
        sanitizeErrorMessage(`Gemini busy — switching to Groq backup AI (${fallbackModelName})...`),
      );
    }
  } else {
    const fallbackModelName = groqModels[0] || 'llama-3.3-70b-versatile';
    console.log(
      `[AI Router]${labelPrefix} No Gemini API key configured; routing directly to Groq (${fallbackModelName}).`,
    );
    options.onStatus?.(
      sanitizeErrorMessage(`Analyzing study chunk with Groq AI (${fallbackModelName})...`),
    );
  }

  try {
    return await generateInsightsWithGroq(chunkText, {
      ...options.groqOptions,
      keys: groqKeys,
      models: groqModels,
      env,
      label: options.label,
      onStatus: options.onStatus,
    });
  } catch (groqErr) {
    const safeGroqMsg = sanitizeErrorMessage(
      groqErr instanceof Error ? groqErr.message : String(groqErr),
      [...geminiKeys, ...groqKeys],
    );
    if (geminiError) {
      const safeGeminiMsg = sanitizeErrorMessage(
        geminiError instanceof Error ? geminiError.message : String(geminiError),
        [...geminiKeys, ...groqKeys],
      );
      throw new FailoverExhaustedError(
        `All configured AI providers (Gemini and Groq) failed to complete analysis. Gemini: ${safeGeminiMsg} | Groq: ${safeGroqMsg}`,
        503,
      );
    }
    if (groqErr instanceof FailoverExhaustedError) {
      throw groqErr;
    }
    throw new FailoverExhaustedError(safeGroqMsg, 503);
  }
}

export async function generateInsightsFromAI(
  chunkText: string,
  options?: GeminiCallOptions,
): Promise<AnalyticsPayload> {
  return runWithMultiProviderFailover(chunkText, {
    label: options?.label,
    onStatus: options?.onStatus,
  });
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
