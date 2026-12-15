export interface ExtractedPage {
  page_num: number;
  text: string;
}

export interface FlashcardItem {
  question: string;
  answer: string;
}

export type QuestionDifficulty = 'easy' | 'medium' | 'hard';

export interface PracticeQuestion {
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
  difficulty: QuestionDifficulty;
}

export interface MindMapLeaf {
  id: string;
  label: string;
  summary: string;
  page_ref?: string;
}

export interface MindMapBranch {
  id: string;
  label: string;
  summary: string;
  page_ref?: string;
  leaves: MindMapLeaf[];
}

export interface MindMapRoot {
  id: string;
  label: string;
  summary: string;
  branches: MindMapBranch[];
}

export type GlossaryCategory = 'concept' | 'formula' | 'law' | 'person';

export interface GlossaryItem {
  term: string;
  definition: string;
  category: GlossaryCategory;
  page_ref?: string;
}

export interface AnalyticsPayload {
  summary: string;
  key_points: string[];
  timeline_dates: string[];
  historians_quotes: string[];
  cheat_sheet: string[];
  flashcards: FlashcardItem[];
  practice_questions: PracticeQuestion[];
  mind_map: MindMapRoot;
  glossary: GlossaryItem[];
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Validates that a binary buffer begins with the PDF file signature (`%PDF-`).
 */
export function isValidPdfBuffer(buffer: Buffer | Uint8Array): boolean {
  if (!buffer || buffer.length < 5) return false;
  return (
    buffer[0] === 0x25 && // %
    buffer[1] === 0x50 && // P
    buffer[2] === 0x44 && // D
    buffer[3] === 0x46 && // F
    buffer[4] === 0x2d // -
  );
}

/**
 * Detects scanned / image-only / diagram-heavy PDFs where the text layer is
 * absent or too sparse (< 30 characters per page on average) and should be
 * analyzed directly via Gemini multimodal PDF input.
 */
export function shouldUseMultimodalFallback(
  extractedPages: ExtractedPage[],
  totalPages: number,
): boolean {
  if (extractedPages.length === 0) return true;
  const effectivePages = Math.max(1, totalPages || extractedPages.length);
  const totalChars = extractedPages.reduce((sum, p) => sum + (p.text?.trim().length || 0), 0);
  const avgCharsPerPage = totalChars / effectivePages;
  return avgCharsPerPage < 30;
}

/**
 * Character/token-budget chunk packer with trailing context overlap.
 */
export function packPagesByCharBudget(
  extractedPages: ExtractedPage[],
  maxCharsPerChunk = 16000,
  overlapChars = 300,
): string[] {
  const filteredPageBlocks: string[] = [];
  let carryOverText = '';

  for (const page of extractedPages) {
    const pText = (page.text || '').trim();
    const pNum = page.page_num;
    const wordCount = countWords(pText);

    if (wordCount < 15) {
      continue;
    }

    if (wordCount < 50) {
      carryOverText += `\n--- PAGE ${pNum} ---\n${pText}\n`;
      continue;
    }

    const finalBlockText = `${carryOverText}\n--- PAGE ${pNum} ---\n${pText}\n`.trim();
    filteredPageBlocks.push(finalBlockText);
    carryOverText = '';
  }

  if (carryOverText && filteredPageBlocks.length > 0) {
    filteredPageBlocks[filteredPageBlocks.length - 1] += `\n${carryOverText.trim()}`;
  } else if (carryOverText) {
    filteredPageBlocks.push(carryOverText.trim());
  }

  if (filteredPageBlocks.length === 0 && extractedPages.length > 0) {
    const rawBlocks = extractedPages
      .filter((p) => (p.text || '').trim().length > 0)
      .map((p) => `--- PAGE ${p.page_num} ---\n${p.text.trim()}`);
    if (rawBlocks.length > 0) {
      filteredPageBlocks.push(rawBlocks.join('\n\n'));
    }
  }

  const safeBudget = Math.max(500, maxCharsPerChunk);
  const safeOverlap = Math.max(0, overlapChars);
  const chunks: string[] = [];
  let currentBlocks: string[] = [];
  let currentLength = 0;

  for (const block of filteredPageBlocks) {
    if (currentBlocks.length > 0 && currentLength + block.length + 2 > safeBudget) {
      const completedChunk = currentBlocks.join('\n\n');
      chunks.push(completedChunk);

      if (safeOverlap > 0) {
        const prevBlock = currentBlocks[currentBlocks.length - 1];
        const snippet = prevBlock.slice(-safeOverlap).replace(/\s+/g, ' ').trim();
        const bridge = `[PRIOR PAGE CONTEXT — DO NOT SUMMARIZE]: ${snippet}`;
        currentBlocks = [bridge, block];
        currentLength = bridge.length + block.length + 2;
      } else {
        currentBlocks = [block];
        currentLength = block.length;
      }
    } else {
      currentBlocks.push(block);
      currentLength += block.length + 2;
    }
  }

  if (currentBlocks.length > 0) {
    chunks.push(currentBlocks.join('\n\n'));
  }

  return chunks;
}

export function filterAndPackPages(
  extractedPages: ExtractedPage[],
  maxCharsOrLegacyChunkSize = 16000,
): string[] {
  if (maxCharsOrLegacyChunkSize <= 50) {
    const allChunks = packPagesByCharBudget(extractedPages, Number.MAX_SAFE_INTEGER, 0);
    if (allChunks.length === 0) return [];
    const blocks = allChunks[0].split(/\n\n(?=--- PAGE )/);
    const grouped: string[] = [];
    const size = Math.max(1, maxCharsOrLegacyChunkSize);
    for (let i = 0; i < blocks.length; i += size) {
      grouped.push(blocks.slice(i, i + size).join('\n\n'));
    }
    return grouped;
  }
  return packPagesByCharBudget(extractedPages, maxCharsOrLegacyChunkSize);
}

function normalizeForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenJaccardSimilarity(a: string, b: string): number {
  const setA = new Set(a.split(' ').filter(Boolean));
  const setB = new Set(b.split(' ').filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function deduplicateStrings(items: string[], threshold = 0.85): string[] {
  const result: string[] = [];
  const normalizedSeen: string[] = [];

  for (const raw of items) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const norm = normalizeForComparison(trimmed);
    if (!norm) continue;

    const isDup = normalizedSeen.some(
      (seen) => seen === norm || tokenJaccardSimilarity(seen, norm) >= threshold,
    );
    if (!isDup) {
      normalizedSeen.push(norm);
      result.push(trimmed);
    }
  }
  return result;
}

export function deduplicateFlashcards(
  cards: FlashcardItem[],
  threshold = 0.85,
): FlashcardItem[] {
  const result: FlashcardItem[] = [];
  const normalizedQuestions: string[] = [];

  for (const card of cards) {
    if (!card || typeof card.question !== 'string' || typeof card.answer !== 'string') {
      continue;
    }
    const question = card.question.trim();
    const answer = card.answer.trim();
    if (!question || !answer) continue;

    const normQ = normalizeForComparison(question);
    const existingIdx = normalizedQuestions.findIndex(
      (seen) => seen === normQ || tokenJaccardSimilarity(seen, normQ) >= threshold,
    );

    if (existingIdx === -1) {
      normalizedQuestions.push(normQ);
      result.push({ question, answer });
    } else if (answer.length > result[existingIdx].answer.length) {
      result[existingIdx] = { question, answer };
    }
  }

  return result;
}

function normalizeDifficulty(value: unknown): QuestionDifficulty {
  const normalized = String(value || '').toLowerCase().trim();
  if (normalized === 'easy' || normalized === 'medium' || normalized === 'hard') {
    return normalized;
  }
  return 'medium';
}

/**
 * Validates and deduplicates MCQ practice questions across chunks.
 */
export function deduplicatePracticeQuestions(
  questions: Array<Partial<PracticeQuestion> | null | undefined>,
  threshold = 0.85,
): PracticeQuestion[] {
  const result: PracticeQuestion[] = [];
  const normalizedSeen: string[] = [];

  for (const raw of questions) {
    if (!raw || typeof raw !== 'object') continue;
    const question = typeof raw.question === 'string' ? raw.question.trim() : '';
    const options = Array.isArray(raw.options)
      ? raw.options
          .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
          .map((o) => o.trim())
      : [];
    if (!question || options.length < 2) continue;

    const rawIndex = typeof raw.correct_index === 'number' ? Math.trunc(raw.correct_index) : 0;
    const correct_index =
      rawIndex >= 0 && rawIndex < options.length ? rawIndex : 0;
    const explanation =
      typeof raw.explanation === 'string' && raw.explanation.trim()
        ? raw.explanation.trim()
        : `The correct answer is "${options[correct_index]}".`;
    const difficulty = normalizeDifficulty(raw.difficulty);

    const normQ = normalizeForComparison(question);
    const existingIdx = normalizedSeen.findIndex(
      (seen) => seen === normQ || tokenJaccardSimilarity(seen, normQ) >= threshold,
    );

    if (existingIdx === -1) {
      normalizedSeen.push(normQ);
      result.push({ question, options, correct_index, explanation, difficulty });
    } else if (explanation.length > result[existingIdx].explanation.length) {
      result[existingIdx] = { question, options, correct_index, explanation, difficulty };
    }
  }

  return result;
}

function normalizeGlossaryCategory(value: unknown): GlossaryCategory {
  const normalized = String(value || '').toLowerCase().trim();
  if (
    normalized === 'concept' ||
    normalized === 'formula' ||
    normalized === 'law' ||
    normalized === 'person'
  ) {
    return normalized;
  }
  return 'concept';
}

/**
 * Sanitizes and deduplicates glossary terms across chunks, keeping the richer definition.
 */
export function deduplicateGlossary(
  items: Array<Partial<GlossaryItem> | null | undefined>,
  threshold = 0.85,
): GlossaryItem[] {
  const result: GlossaryItem[] = [];
  const normalizedTerms: string[] = [];

  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const term = typeof raw.term === 'string' ? raw.term.trim() : '';
    const definition = typeof raw.definition === 'string' ? raw.definition.trim() : '';
    if (!term || !definition) continue;

    const category = normalizeGlossaryCategory(raw.category);
    const page_ref =
      typeof raw.page_ref === 'string' && raw.page_ref.trim() ? raw.page_ref.trim() : undefined;

    const normT = normalizeForComparison(term);
    if (!normT) continue;

    const existingIdx = normalizedTerms.findIndex(
      (seen) => seen === normT || tokenJaccardSimilarity(seen, normT) >= threshold,
    );

    if (existingIdx === -1) {
      normalizedTerms.push(normT);
      result.push(page_ref ? { term, definition, category, page_ref } : { term, definition, category });
    } else if (definition.length > result[existingIdx].definition.length) {
      const preservedPage = page_ref || result[existingIdx].page_ref;
      result[existingIdx] = preservedPage
        ? { term, definition, category, page_ref: preservedPage }
        : { term, definition, category };
    }
  }

  return result;
}

export interface RawMindMapInput {
  id?: string;
  label?: string;
  summary?: string;
  branches?: Array<{
    id?: string;
    label?: string;
    summary?: string;
    page_ref?: string;
    leaves?: Array<{
      id?: string;
      label?: string;
      summary?: string;
      page_ref?: string;
    }>;
  }>;
}

/**
 * Merges chunk-level 3-level mind maps into a unified root with deduplicated
 * branches and leaves, assigning deterministic IDs (root, b-0, b-0-l-0).
 */
export function mergeMindMaps(
  rawMaps: Array<RawMindMapInput | null | undefined>,
  fallbackRootLabel = 'Document Concepts',
  branchThreshold = 0.65,
  leafThreshold = 0.75,
): MindMapRoot {
  let rootLabel = '';
  let rootSummary = '';

  const mergedBranches: Array<{
    label: string;
    normLabel: string;
    summary: string;
    page_ref?: string;
    leaves: Array<{ label: string; normLabel: string; summary: string; page_ref?: string }>;
  }> = [];

  for (const raw of rawMaps) {
    if (!raw || typeof raw !== 'object') continue;

    const candidateLabel = typeof raw.label === 'string' ? raw.label.trim() : '';
    const candidateSummary = typeof raw.summary === 'string' ? raw.summary.trim() : '';
    if (!rootLabel && candidateLabel) {
      rootLabel = candidateLabel;
    }
    if (candidateSummary.length > rootSummary.length) {
      rootSummary = candidateSummary;
    }

    const rawBranches = Array.isArray(raw.branches) ? raw.branches : [];
    for (const branch of rawBranches) {
      if (!branch || typeof branch !== 'object') continue;
      const bLabel = typeof branch.label === 'string' ? branch.label.trim() : '';
      if (!bLabel) continue;
      const bNorm = normalizeForComparison(bLabel);
      if (!bNorm) continue;

      const bSummary =
        typeof branch.summary === 'string' && branch.summary.trim()
          ? branch.summary.trim()
          : `Core concepts related to ${bLabel}.`;
      const bPageRef =
        typeof branch.page_ref === 'string' && branch.page_ref.trim()
          ? branch.page_ref.trim()
          : undefined;

      let target = mergedBranches.find(
        (existing) =>
          existing.normLabel === bNorm ||
          tokenJaccardSimilarity(existing.normLabel, bNorm) >= branchThreshold,
      );

      if (!target) {
        if (mergedBranches.length >= 10) continue;
        target = {
          label: bLabel,
          normLabel: bNorm,
          summary: bSummary,
          page_ref: bPageRef,
          leaves: [],
        };
        mergedBranches.push(target);
      } else {
        if (bSummary.length > target.summary.length) {
          target.summary = bSummary;
        }
        if (!target.page_ref && bPageRef) {
          target.page_ref = bPageRef;
        }
      }

      const rawLeaves = Array.isArray(branch.leaves) ? branch.leaves : [];
      for (const leaf of rawLeaves) {
        if (!leaf || typeof leaf !== 'object') continue;
        const lLabel = typeof leaf.label === 'string' ? leaf.label.trim() : '';
        if (!lLabel) continue;
        const lNorm = normalizeForComparison(lLabel);
        if (!lNorm) continue;

        const lSummary =
          typeof leaf.summary === 'string' && leaf.summary.trim()
            ? leaf.summary.trim()
            : `Key sub-concept under ${target.label}.`;
        const lPageRef =
          typeof leaf.page_ref === 'string' && leaf.page_ref.trim()
            ? leaf.page_ref.trim()
            : undefined;

        const existingLeaf = target.leaves.find(
          (seen) =>
            seen.normLabel === lNorm ||
            tokenJaccardSimilarity(seen.normLabel, lNorm) >= leafThreshold,
        );

        if (!existingLeaf) {
          if (target.leaves.length >= 6) continue;
          target.leaves.push({
            label: lLabel,
            normLabel: lNorm,
            summary: lSummary,
            page_ref: lPageRef,
          });
        } else {
          if (lSummary.length > existingLeaf.summary.length) {
            existingLeaf.summary = lSummary;
          }
          if (!existingLeaf.page_ref && lPageRef) {
            existingLeaf.page_ref = lPageRef;
          }
        }
      }
    }
  }

  return {
    id: 'root',
    label: rootLabel || fallbackRootLabel,
    summary:
      rootSummary ||
      'Interactive hierarchy of the primary themes and sub-concepts extracted from this document.',
    branches: mergedBranches.map((branch, bIdx) => ({
      id: `b-${bIdx}`,
      label: branch.label,
      summary: branch.summary,
      ...(branch.page_ref ? { page_ref: branch.page_ref } : {}),
      leaves: branch.leaves.map((leaf, lIdx) => ({
        id: `b-${bIdx}-l-${lIdx}`,
        label: leaf.label,
        summary: leaf.summary,
        ...(leaf.page_ref ? { page_ref: leaf.page_ref } : {}),
      })),
    })),
  };
}

export function extractChronologicalYear(entry: string): number | null {
  const bceMatch = entry.match(/\b(\d{1,4})\s*(?:BCE|BC|ईसा\s*पूर्व)\b/i);
  if (bceMatch) {
    return -Number(bceMatch[1]);
  }
  const yearMatch = entry.match(/\b([12]\d{3}|\d{3})\b/);
  if (yearMatch) {
    return Number(yearMatch[1]);
  }
  return null;
}

export function sortTimelineChronologically(entries: string[]): string[] {
  return entries
    .map((text, index) => ({
      text,
      index,
      year: extractChronologicalYear(text),
    }))
    .sort((a, b) => {
      if (a.year === null && b.year === null) return a.index - b.index;
      if (a.year === null) return 1;
      if (b.year === null) return -1;
      if (a.year !== b.year) return a.year - b.year;
      return a.index - b.index;
    })
    .map((item) => item.text);
}

/**
 * Master Analysis Aggregator with deduplication, MCQ normalization, and chronological sorting.
 */
export function aggregateInsights(
  insightsResults: Array<Partial<AnalyticsPayload> | null | undefined>,
): AnalyticsPayload {
  const aggregatedSummaryBlocks: string[] = [];
  const rawKeyPoints: string[] = [];
  const rawTimelineDates: string[] = [];
  const rawHistoriansQuotes: string[] = [];
  const rawCheatSheet: string[] = [];
  const rawFlashcards: FlashcardItem[] = [];
  const rawPracticeQuestions: PracticeQuestion[] = [];
  const rawMindMaps: RawMindMapInput[] = [];
  const rawGlossary: GlossaryItem[] = [];

  for (const chunkData of insightsResults) {
    if (!chunkData || typeof chunkData !== 'object') {
      continue;
    }

    if (typeof chunkData.summary === 'string' && chunkData.summary.trim()) {
      aggregatedSummaryBlocks.push(chunkData.summary.trim());
    }
    if (Array.isArray(chunkData.key_points)) {
      rawKeyPoints.push(...chunkData.key_points);
    }
    if (Array.isArray(chunkData.timeline_dates)) {
      rawTimelineDates.push(...chunkData.timeline_dates);
    }
    if (Array.isArray(chunkData.historians_quotes)) {
      rawHistoriansQuotes.push(...chunkData.historians_quotes);
    }
    if (Array.isArray(chunkData.cheat_sheet)) {
      rawCheatSheet.push(...chunkData.cheat_sheet);
    }
    if (Array.isArray(chunkData.flashcards)) {
      rawFlashcards.push(...chunkData.flashcards);
    }
    if (Array.isArray(chunkData.practice_questions)) {
      rawPracticeQuestions.push(...chunkData.practice_questions);
    }
    if (chunkData.mind_map && typeof chunkData.mind_map === 'object') {
      rawMindMaps.push(chunkData.mind_map);
    }
    if (Array.isArray(chunkData.glossary)) {
      rawGlossary.push(...chunkData.glossary);
    }
  }

  const finalSummaryString =
    aggregatedSummaryBlocks.join('\n\n').trim() ||
    'Processing block completed. Structural data isolated.';

  return {
    summary: finalSummaryString,
    key_points: deduplicateStrings(rawKeyPoints),
    timeline_dates: sortTimelineChronologically(deduplicateStrings(rawTimelineDates)),
    historians_quotes: deduplicateStrings(rawHistoriansQuotes),
    cheat_sheet: deduplicateStrings(rawCheatSheet),
    flashcards: deduplicateFlashcards(rawFlashcards),
    practice_questions: deduplicatePracticeQuestions(rawPracticeQuestions),
    mind_map: mergeMindMaps(rawMindMaps),
    glossary: deduplicateGlossary(rawGlossary),
  };
}

export function resolveApiKeys(env: Record<string, string | undefined>): string[] {
  const candidates = [
    env.GEMINI_API_KEY,
    env.GEMINI_API_KEY_PRIMARY,
    env.GEMINI_API_KEY_SECONDARY,
    env.GEMINI_API_KEY_TERTIARY,
  ];

  const activeKeys: string[] = [];
  for (const raw of candidates) {
    const key = raw?.trim();
    if (key && !key.startsWith('your_') && !activeKeys.includes(key)) {
      activeKeys.push(key);
    }
  }
  return activeKeys;
}

export const DEFAULT_PRIMARY_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

/**
 * Resolves the ordered, deduplicated Gemini model chain from environment variables
 * (`GEMINI_MODEL` -> `GEMINI_FALLBACK_MODEL`) with safe defaults.
 */
export function resolveModelChain(env: Record<string, string | undefined>): string[] {
  const primary = env.GEMINI_MODEL?.trim() || DEFAULT_PRIMARY_MODEL;
  const rawFallback = env.GEMINI_FALLBACK_MODEL;
  const fallback =
    rawFallback === undefined
      ? DEFAULT_FALLBACK_MODEL
      : rawFallback.trim();

  const chain: string[] = [];
  if (primary) chain.push(primary);
  if (fallback && !chain.includes(fallback)) {
    chain.push(fallback);
  }
  return chain;
}

export interface ClassifiedGeminiError {
  code?: number;
  status?: string;
  isTransient: boolean;
  isRateLimit: boolean;
  isUnavailable: boolean;
  isAuthError: boolean;
  isModelNotFound: boolean;
  isNonRetryable: boolean;
  summary: string;
}

/**
 * Strips any potential API key patterns or query tokens from error text before logging.
 */
export function sanitizeErrorMessage(raw: string): string {
  return String(raw || '')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classifies Gemini SDK / HTTP errors to distinguish transient 503 UNAVAILABLE &
 * 429 RESOURCE_EXHAUSTED spikes from permanent auth or payload errors.
 */
export function classifyGeminiError(err: unknown): ClassifiedGeminiError {
  const errObj = (err && typeof err === 'object' ? err : {}) as Record<string, unknown>;
  const nestedErr =
    errObj.error && typeof errObj.error === 'object'
      ? (errObj.error as Record<string, unknown>)
      : undefined;

  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof errObj.message === 'string'
        ? errObj.message
        : String(err ?? 'Unknown error');

  const sanitized = sanitizeErrorMessage(rawMessage);

  // Extract numeric HTTP status code from Error properties or embedded JSON
  let code: number | undefined;
  const numericCandidates = [
    errObj.status,
    errObj.statusCode,
    errObj.code,
    nestedErr?.code,
  ];
  for (const cand of numericCandidates) {
    if (typeof cand === 'number' && Number.isFinite(cand)) {
      code = cand;
      break;
    }
    if (typeof cand === 'string' && /^\d{3}$/.test(cand.trim())) {
      code = Number(cand.trim());
      break;
    }
  }
  if (code === undefined) {
    const codeMatch = sanitized.match(/"code"\s*:\s*(\d{3})|\bHTTP\s+(\d{3})\b|\bstatus[:\s]+(\d{3})\b|\b(429|500|502|503|504|404|403|401)\b/i);
    const matchedNum = codeMatch?.slice(1).find(Boolean);
    if (matchedNum) code = Number(matchedNum);
  }

  // Extract gRPC / Gemini status string
  let status: string | undefined;
  const statusCandidates = [
    typeof errObj.status === 'string' && !/^\d+$/.test(errObj.status) ? errObj.status : undefined,
    typeof nestedErr?.status === 'string' ? nestedErr.status : undefined,
  ];
  for (const cand of statusCandidates) {
    if (cand && cand.trim()) {
      status = cand.trim().toUpperCase();
      break;
    }
  }
  if (!status) {
    const statusMatch = sanitized.match(
      /\b(UNAVAILABLE|RESOURCE_EXHAUSTED|DEADLINE_EXCEEDED|INTERNAL|PERMISSION_DENIED|UNAUTHENTICATED|NOT_FOUND|INVALID_ARGUMENT)\b/,
    );
    if (statusMatch) status = statusMatch[1];
  }

  const lower = sanitized.toLowerCase();

  const isRateLimit =
    code === 429 ||
    status === 'RESOURCE_EXHAUSTED' ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('quota exceeded');

  const isUnavailable =
    code === 503 ||
    status === 'UNAVAILABLE' ||
    lower.includes('high demand') ||
    lower.includes('service unavailable') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('overloaded');

  const isNetworkTransient =
    code === 502 ||
    code === 504 ||
    code === 500 ||
    status === 'DEADLINE_EXCEEDED' ||
    status === 'INTERNAL' ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed') ||
    lower.includes('socket hang up') ||
    lower.includes('network error');

  const isAuthError =
    code === 401 ||
    code === 403 ||
    status === 'PERMISSION_DENIED' ||
    status === 'UNAUTHENTICATED' ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('no gemini api key');

  const isModelNotFound =
    code === 404 ||
    status === 'NOT_FOUND' ||
    (lower.includes('model') && lower.includes('not found'));

  const isPayloadFatal =
    lower.includes('exceeds the 20 mb') ||
    lower.includes('cannot analyze an empty') ||
    status === 'INVALID_ARGUMENT';

  const isTransient = !isAuthError && !isPayloadFatal && (isRateLimit || isUnavailable || isNetworkTransient);
  const isNonRetryable = isAuthError || isPayloadFatal;

  const shortReason = isUnavailable
    ? '503 UNAVAILABLE (high demand)'
    : isRateLimit
      ? '429 RESOURCE_EXHAUSTED (rate limit)'
      : isModelNotFound
        ? '404 NOT_FOUND (model unavailable)'
        : isAuthError
          ? `${code ?? 403} AUTH_ERROR`
          : code
            ? `${code} ${status ?? 'ERROR'}`
            : status ?? 'ERROR';

  const conciseDetail =
    sanitized.length > 180 ? `${sanitized.slice(0, 177)}...` : sanitized;

  return {
    code,
    status,
    isTransient,
    isRateLimit,
    isUnavailable,
    isAuthError,
    isModelNotFound,
    isNonRetryable,
    summary: conciseDetail ? `${shortReason}: ${conciseDetail}` : shortReason,
  };
}

export interface BackoffOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  maxJitterMs?: number;
  rng?: () => number;
}

/**
 * Computes exponential backoff with bounded random jitter:
 * retryIndex 0 -> ~1500ms + [0..400ms]
 * retryIndex 1 -> ~3000ms + [0..400ms]
 * retryIndex 2 -> ~6000ms + [0..400ms]
 */
export function computeBackoffDelayMs(
  retryIndex: number,
  options: BackoffOptions = {},
): number {
  const baseDelayMs = options.baseDelayMs ?? 1500;
  const maxDelayMs = options.maxDelayMs ?? 12000;
  const maxJitterMs = options.maxJitterMs ?? 400;
  const rng = options.rng ?? Math.random;

  const exponent = Math.max(0, Math.trunc(retryIndex));
  const expDelay = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, exponent));
  const rawJitter = Math.max(0, Math.min(1, rng())) * Math.max(0, maxJitterMs);
  return Math.round(expDelay + rawJitter);
}

const VERCEL_ORIGIN_RE =
  /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.vercel\.app$/i;
const LOCAL_DEV_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i;
const DEFAULT_ALLOWED_ORIGINS = ['https://pagiverse-1.onrender.com'];

/**
 * Validates whether a request Origin header is permitted for cross-origin API & SSE access
 * (supports Vercel preview/prod domains, Render deployment, local dev, and configured env origins).
 */
export function isAllowedCorsOrigin(
  origin: string | undefined,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!origin) return false;
  const normalized = origin.trim().replace(/\/+$/, '');
  if (!normalized) return false;

  if (VERCEL_ORIGIN_RE.test(normalized) || LOCAL_DEV_ORIGIN_RE.test(normalized)) {
    return true;
  }

  if (DEFAULT_ALLOWED_ORIGINS.includes(normalized)) {
    return true;
  }

  const configured = [env.ALLOWED_ORIGINS, env.FRONTEND_ORIGIN, env.CORS_ORIGINS]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .flatMap((v) => v.split(','))
    .map((v) => v.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return configured.includes(normalized);
}

export async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function consume() {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex++;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  }

  const workerCount = Math.min(Math.max(1, limit), items.length);
  await Promise.all(Array.from({ length: workerCount }, () => consume()));
  return results;
}
