import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { jsPDF } from 'jspdf';
import {
  aggregateInsights,
  buildSmartModelChain,
  classifyGeminiError,
  computeBackoffDelayMs,
  countWords,
  deduplicateFlashcards,
  deduplicateGlossary,
  deduplicatePracticeQuestions,
  deduplicateStrings,
  extractChronologicalYear,
  extractJsonObjectString,
  GROQ_CHAT_COMPLETIONS_URL,
  isAllowedCorsOrigin,
  isCandidateGenerationModel,
  isValidPdfBuffer,
  mergeMindMaps,
  packPagesByCharBudget,
  resolveApiKeys,
  resolveGroqApiKeys,
  resolveGroqModelChain,
  resolveModelChain,
  runWithConcurrency,
  sanitizeErrorMessage,
  shouldUseMultimodalFallback,
  sortTimelineChronologically,
} from './pipeline.ts';
import {
  discoverAvailableModels,
  extractTextFromPdfBuffer,
  FailoverExhaustedError,
  generateInsightsWithGroq,
  getUnavailableModelIds,
  resetModelDiscoveryCache,
  runWithKeyAndModelFailover,
  runWithMultiProviderFailover,
} from './gemini.ts';
import { createApp, runWithRetries } from './app.ts';
import { clearStore, createDocument, updateDocumentProgress } from './store.ts';

function makeWords(count: number, prefix = 'word'): string {
  return Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`).join(' ');
}

test('isValidPdfBuffer validates %PDF- magic header bytes', () => {
  assert.equal(isValidPdfBuffer(Buffer.from('%PDF-1.7 sample')), true);
  assert.equal(isValidPdfBuffer(Buffer.from('<html>not a pdf</html>')), false);
  assert.equal(isValidPdfBuffer(Buffer.from('%PDF')), false);
});

test('shouldUseMultimodalFallback triggers on empty or low-density scanned PDFs', () => {
  assert.equal(shouldUseMultimodalFallback([], 5), true);
  assert.equal(
    shouldUseMultimodalFallback([{ page_num: 1, text: 'Slide 1' }], 4),
    true,
  );
  assert.equal(
    shouldUseMultimodalFallback([{ page_num: 1, text: makeWords(60, 'concept') }], 1),
    false,
  );
});

test('packPagesByCharBudget drops noise (<15w), merges thin pages (15-49w), respects char budget, and adds trailing overlap bridge', () => {
  const pages = [
    { page_num: 1, text: 'Header Footer 2025' }, // 3 words -> dropped
    { page_num: 2, text: makeWords(20, 'thin') }, // 20 words -> merged into page 3
    { page_num: 3, text: makeWords(60, 'dense') }, // ~480 chars
    { page_num: 4, text: makeWords(60, 'chapter') }, // ~540 chars -> triggers second chunk under 700-char budget
  ];

  const chunks = packPagesByCharBudget(pages, 700, 120);
  assert.equal(chunks.length, 2);
  assert.ok(!chunks[0].includes('PAGE 1'), 'Page 1 (<15 words) should be dropped');
  assert.ok(chunks[0].includes('--- PAGE 2 ---'), 'Page 2 should merge with page 3');
  assert.ok(chunks[0].includes('--- PAGE 3 ---'), 'Page 3 should be in chunk 1');
  assert.ok(
    chunks[1].includes('[PRIOR PAGE CONTEXT — DO NOT SUMMARIZE]:'),
    'Chunk 2 should contain trailing context bridge from chunk 1',
  );
  assert.ok(chunks[1].includes('--- PAGE 4 ---'), 'Page 4 should be in chunk 2');
});

test('packPagesByCharBudget falls back cleanly for very short PDFs where every page is <15 words', () => {
  const pages = [{ page_num: 1, text: 'Brief syllabus note on algorithms' }];
  const chunks = packPagesByCharBudget(pages, 16000, 300);
  assert.equal(chunks.length, 1);
  assert.ok(chunks[0].includes('Brief syllabus note on algorithms'));
});

test('deduplicateStrings removes exact and near-duplicate insights while preserving order', () => {
  const deduped = deduplicateStrings([
    'Merge Sort runs in O(n log n) worst-case time complexity.',
    'merge sort runs in o(n log n) worst case time complexity',
    'Quicksort uses divide and conquer partitioning.',
  ]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0], 'Merge Sort runs in O(n log n) worst-case time complexity.');
  assert.equal(deduped[1], 'Quicksort uses divide and conquer partitioning.');
});

test('deduplicateFlashcards keeps richer answer for duplicate questions', () => {
  const cards = deduplicateFlashcards([
    { question: 'What is Merge Sort complexity?', answer: 'O(n log n)' },
    {
      question: 'what is merge sort complexity',
      answer: 'O(n log n) in best, average, and worst cases with O(n) space.',
    },
  ]);
  assert.equal(cards.length, 1);
  assert.ok(cards[0].answer.includes('O(n) space'));
});

test('sortTimelineChronologically handles BCE, CE years, and undated items', () => {
  assert.equal(extractChronologicalYear('326 BCE - Battle of the Hydaspes'), -326);
  assert.equal(extractChronologicalYear('1945 - Merge Sort introduced'), 1945);
  assert.equal(extractChronologicalYear('Undated conceptual milestone'), null);

  const sorted = sortTimelineChronologically([
    '1980 - Master Theorem formalized',
    'Undated structural shift',
    '326 BCE - Alexander crossed the Indus',
    '1945 - Von Neumann designed Merge Sort',
  ]);
  assert.deepEqual(sorted, [
    '326 BCE - Alexander crossed the Indus',
    '1945 - Von Neumann designed Merge Sort',
    '1980 - Master Theorem formalized',
    'Undated structural shift',
  ]);
});

test('aggregateInsights merges, deduplicates, and chronologically sorts multi-chunk outputs', () => {
  const merged = aggregateInsights([
    {
      summary: '### Page 1 Summary\n- Point A',
      key_points: ['Divide and conquer splits problems recursively.'],
      timeline_dates: ['1980 - Master Theorem formalized'],
      historians_quotes: ['Quote A'],
      cheat_sheet: ['Merge Sort: O(n log n)'],
      flashcards: [{ question: 'Q1?', answer: 'A1' }],
      practice_questions: [
        {
          question: 'Which sort is stable?',
          options: ['Merge Sort', 'Heap Sort', 'Selection Sort', 'Quicksort'],
          correct_index: 0,
          explanation: 'Merge Sort preserves equal element order.',
          difficulty: 'easy',
        },
      ],
      mind_map: {
        id: 'root',
        label: 'Sorting Algorithms',
        summary: 'Comparison sorting techniques',
        branches: [
          {
            id: 'b-0',
            label: 'Divide and Conquer Sorting',
            summary: 'Recursive split and merge',
            page_ref: 'Page 1',
            leaves: [
              { id: 'b-0-l-0', label: 'Merge Sort', summary: 'Stable O(n log n)', page_ref: 'Page 1' },
            ],
          },
        ],
      },
      glossary: [
        { term: 'Merge Sort', definition: 'Stable sort.', category: 'concept', page_ref: 'Page 1' },
      ],
    },
    {
      summary: '### Page 2 Summary\n- Point B',
      key_points: ['divide and conquer splits problems recursively'],
      timeline_dates: ['1945 - Merge Sort invented'],
      historians_quotes: ['Quote B'],
      cheat_sheet: ['Merge Sort: O(n log n)'],
      flashcards: [{ question: 'Q2?', answer: 'A2' }],
      practice_questions: [
        {
          question: 'which sort is stable',
          options: ['Merge Sort', 'Heap Sort', 'Selection Sort', 'Quicksort'],
          correct_index: 0,
          explanation: 'Merge Sort preserves equal element order by always taking the left half element first on ties.',
          difficulty: 'easy',
        },
      ],
      mind_map: {
        id: 'root',
        label: 'Sorting Algorithms',
        summary: 'Comparison and non-comparison sorting techniques',
        branches: [
          {
            id: 'b-0',
            label: 'divide and conquer sorting',
            summary: 'Recursive split and merge strategies',
            page_ref: 'Page 2',
            leaves: [
              { id: 'b-0-l-0', label: 'merge sort', summary: 'Stable O(n log n) algorithm requiring O(n) auxiliary space', page_ref: 'Page 2' },
              { id: 'b-0-l-1', label: 'Quicksort', summary: 'In-place partitioning sort', page_ref: 'Page 2' },
            ],
          },
        ],
      },
      glossary: [
        {
          term: 'merge sort',
          definition: 'Stable O(n log n) divide-and-conquer sorting algorithm using O(n) auxiliary space.',
          category: 'concept',
          page_ref: 'Page 2',
        },
        {
          term: 'Master Theorem',
          definition: 'T(n) = aT(n/b) + f(n) asymptotic recurrence solver.',
          category: 'formula',
          page_ref: 'Page 2',
        },
      ],
    },
  ]);

  assert.equal(merged.key_points.length, 1);
  assert.deepEqual(merged.timeline_dates, [
    '1945 - Merge Sort invented',
    '1980 - Master Theorem formalized',
  ]);
  assert.equal(merged.cheat_sheet.length, 1);
  assert.equal(merged.flashcards.length, 2);
  assert.equal(merged.practice_questions.length, 1);
  assert.ok(merged.practice_questions[0].explanation.includes('left half'));
  assert.ok(merged.mind_map);
  assert.equal(merged.mind_map.id, 'root');
  assert.equal(merged.mind_map.branches.length, 1);
  assert.equal(merged.mind_map.branches[0].id, 'b-0');
  assert.equal(merged.mind_map.branches[0].leaves.length, 2);
  assert.equal(merged.mind_map.branches[0].leaves[0].id, 'b-0-l-0');
  assert.equal(merged.mind_map.branches[0].leaves[1].id, 'b-0-l-1');
  assert.equal(merged.glossary.length, 2);
  assert.ok(merged.glossary[0].definition.includes('auxiliary space'));
});

test('mergeMindMaps merges similar branches, deduplicates leaves, and assigns deterministic IDs', () => {
  const merged = mergeMindMaps([
    {
      id: 'x',
      label: 'Cell Biology',
      summary: 'Overview',
      branches: [
        {
          id: 'old-1',
          label: 'Mitosis Phases',
          summary: 'Division phases',
          leaves: [
            { id: 'l1', label: 'Prophase', summary: 'Short' },
            { id: 'l2', label: 'Metaphase', summary: 'Alignment at equator' },
          ],
        },
      ],
    },
    {
      id: 'y',
      label: 'Cell Biology & Division',
      summary: 'Detailed cell cycle overview',
      branches: [
        {
          id: 'old-2',
          label: 'mitosis phases',
          summary: 'Four ordered nuclear division stages',
          leaves: [
            { id: 'l3', label: 'prophase', summary: 'Chromatin condenses into visible chromosomes' },
            { id: 'l4', label: 'Anaphase', summary: 'Sister chromatids separate' },
          ],
        },
        {
          id: 'old-3',
          label: 'Cell Cycle Checkpoints',
          summary: 'G1, G2, and M checkpoints',
          leaves: [{ id: 'l5', label: 'p53 Pathway', summary: 'DNA damage response' }],
        },
      ],
    },
  ]);

  assert.ok(merged);
  assert.equal(merged.id, 'root');
  assert.equal(merged.branches.length, 2);
  assert.equal(merged.branches[0].id, 'b-0');
  assert.equal(merged.branches[0].leaves.length, 3);
  assert.ok(merged.branches[0].leaves[0].summary.includes('Chromatin condenses'));
  assert.equal(merged.branches[1].id, 'b-1');
  assert.equal(merged.branches[1].leaves[0].id, 'b-1-l-0');
});

test('deduplicateGlossary keeps richer definition and normalizes invalid categories to concept', () => {
  const result = deduplicateGlossary([
    { term: 'Big-O Notation', definition: 'Upper bound.', category: 'formula' },
    { term: 'big o notation', definition: 'Asymptotic upper bound describing worst-case growth rate.', category: 'formula' },
    { term: 'Unknown Cat', definition: 'Valid definition', category: 'invalid' as 'concept' },
  ]);

  assert.equal(result.length, 2);
  assert.ok(result[0].definition.includes('Asymptotic upper bound'));
  assert.equal(result[1].category, 'concept');
});

test('deduplicatePracticeQuestions sanitizes invalid items, guards out-of-range correct_index, and keeps richer explanations', () => {
  const deduped = deduplicatePracticeQuestions([
    {
      question: 'Invalid too few options',
      options: ['Only one'],
      correct_index: 0,
      explanation: 'Should be dropped',
      difficulty: 'easy',
    },
    {
      question: 'What is worst-case Quicksort?',
      options: ['O(n)', 'O(n log n)', 'O(n^2)', 'O(1)'],
      correct_index: 2,
      explanation: 'Quadratic.',
      difficulty: 'medium',
    },
    {
      question: 'what is worst case quicksort',
      options: ['O(n)', 'O(n log n)', 'O(n^2)', 'O(1)'],
      correct_index: 99,
      explanation: 'Occurs when pivot selection repeatedly produces unbalanced partitions of size n-1 and 0.',
      difficulty: 'hard',
    },
  ]);

  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].correct_index, 0);
  assert.ok(deduped[0].explanation.includes('unbalanced partitions'));
});

test('resolveApiKeys deduplicates and ignores empty or placeholder keys', () => {
  const keys = resolveApiKeys({
    GEMINI_API_KEY: 'key-alpha',
    GEMINI_API_KEY_PRIMARY: 'key-alpha',
    GEMINI_API_KEY_SECONDARY: 'your_secondary_key_here',
    GEMINI_API_KEY_TERTIARY: 'key-beta',
  });
  assert.deepEqual(keys, ['key-alpha', 'key-beta']);
});

test('runWithConcurrency preserves ordering and respects concurrency cap', async () => {
  let active = 0;
  let maxActive = 0;

  const output = await runWithConcurrency([10, 20, 30, 40], 2, async (item) => {
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 15));
    active--;
    return item * 2;
  });

  assert.deepEqual(output, [20, 40, 60, 80]);
  assert.ok(maxActive <= 2, `Expected max concurrency <= 2, got ${maxActive}`);
});

test('countWords handles empty and multi-whitespace strings', () => {
  assert.equal(countWords('   '), 0);
  assert.equal(countWords('one   two\nthree'), 3);
});

test('extractTextFromPdfBuffer extracts real text from a generated multi-page PDF', async () => {
  const doc = new jsPDF();
  doc.text('Pagiverse page one academic content about algorithms and complexity.', 10, 20);
  doc.addPage();
  doc.text('Pagiverse page two discusses Big-O notation and merge sort.', 10, 20);
  const arrayBuffer = doc.output('arraybuffer');
  const pages = await extractTextFromPdfBuffer(Buffer.from(arrayBuffer));

  assert.equal(pages.length, 2);
  assert.equal(pages[0].page_num, 1);
  assert.ok(pages[0].text.includes('algorithms'));
  assert.equal(pages[1].page_num, 2);
  assert.ok(pages[1].text.includes('merge sort'));
});

test('Express API rejects spoofed non-PDF files and routes scanned PDFs to multimodal fallback', async () => {
  clearStore();
  let multimodalCalled = false;

  const app = createApp({
    extractPdf: async () => ({ pages: [], totalPages: 3 }), // Simulate scanned PDF
    analyzeChunk: async () => {
      throw new Error('Should not call text chunk analyzer for scanned PDF');
    },
    analyzeMultimodalPdf: async () => {
      multimodalCalled = true;
      return {
        summary: '### Page 1 Summary\n- Visual diagram extracted cleanly.',
        key_points: ['Multimodal OCR succeeded.'],
        timeline_dates: ['1959 - Quicksort published'],
        historians_quotes: [],
        cheat_sheet: ['Quicksort average O(n log n)'],
        flashcards: [{ question: 'What did multimodal mode parse?', answer: 'Scanned PDF pages.' }],
        practice_questions: [
          {
            question: 'Which mode analyzed the scanned PDF?',
            options: ['Text regex', 'Multimodal vision', 'CSV import', 'Manual entry'],
            correct_index: 1,
            explanation: 'Low-text PDFs route directly to Gemini multimodal vision.',
            difficulty: 'easy',
          },
        ],
        mind_map: null,
        glossary: [],
      };
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Spoofed file renamed .pdf must fail magic-byte validation with 400
    const badForm = new FormData();
    badForm.append('file', new Blob(['NOT A REAL PDF'], { type: 'application/pdf' }), 'fake.pdf');
    const badRes = await fetch(`${baseUrl}/api/upload`, { method: 'POST', body: badForm });
    assert.equal(badRes.status, 400);

    // 2. Valid %PDF- scanned buffer routes to multimodal fallback
    const goodForm = new FormData();
    goodForm.append('file', new Blob(['%PDF-1.4 scanned-binary'], { type: 'application/pdf' }), 'scanned.pdf');
    const uploadRes = await fetch(`${baseUrl}/api/upload`, { method: 'POST', body: goodForm });
    assert.equal(uploadRes.status, 200);
    const uploaded = (await uploadRes.json()) as { id: string };

    let status = 'processing';
    for (let i = 0; i < 20 && status === 'processing'; i++) {
      await new Promise((r) => setTimeout(r, 25));
      const statusRes = await fetch(`${baseUrl}/api/document/${uploaded.id}`);
      const body = (await statusRes.json()) as { status: string };
      status = body.status;
    }
    assert.equal(status, 'completed');
    assert.equal(multimodalCalled, true);

    const analyticsRes = await fetch(`${baseUrl}/api/document/${uploaded.id}/analytics`);
    const analytics = (await analyticsRes.json()) as {
      summary: string;
      practice_questions: Array<{ question: string }>;
    };
    assert.ok(analytics.summary.includes('Visual diagram extracted cleanly.'));
    assert.equal(analytics.practice_questions.length, 1);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
});

test('GET /api/document/:docId/events streams real-time SSE progress through completion', async () => {
  clearStore();

  const app = createApp({
    extractPdf: async () => {
      await new Promise((r) => setTimeout(r, 30));
      return {
        totalPages: 2,
        pages: [
          { page_num: 1, text: makeWords(65, 'alpha') },
          { page_num: 2, text: makeWords(65, 'beta') },
        ],
      };
    },
    analyzeChunk: async () => {
      await new Promise((r) => setTimeout(r, 30));
      return {
        summary: '### Page 1 Summary\n- Streamed progress works.',
        key_points: ['SSE live telemetry'],
        timeline_dates: [],
        historians_quotes: [],
        cheat_sheet: ['EventSource streams JSON frames'],
        flashcards: [{ question: 'What protocol powers progress?', answer: 'SSE' }],
        practice_questions: [
          {
            question: 'Which MIME type identifies SSE?',
            options: ['text/event-stream', 'application/pdf', 'text/csv', 'image/png'],
            correct_index: 0,
            explanation: 'SSE streams use Content-Type: text/event-stream.',
            difficulty: 'easy',
          },
        ],
        mind_map: null,
        glossary: [],
      };
    },
    analyzeMultimodalPdf: async () => {
      throw new Error('Unexpected multimodal fallback');
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const form = new FormData();
    form.append('file', new Blob(['%PDF-1.7 sse-test'], { type: 'application/pdf' }), 'sse.pdf');
    const uploadRes = await fetch(`${baseUrl}/api/upload`, { method: 'POST', body: form });
    assert.equal(uploadRes.status, 200);
    const uploaded = (await uploadRes.json()) as { id: string };

    const sseRes = await fetch(`${baseUrl}/api/document/${uploaded.id}/events`);
    assert.equal(sseRes.status, 200);
    assert.ok(
      sseRes.headers.get('content-type')?.includes('text/event-stream'),
      'Expected text/event-stream content-type header',
    );

    const rawBody = await sseRes.text();
    const events = rawBody
      .split('\n\n')
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk.startsWith('data:'))
      .map((chunk) => JSON.parse(chunk.replace(/^data:\s*/, '')));

    assert.ok(events.length >= 2, `Expected multiple streamed SSE frames, got ${events.length}`);
    const last = events[events.length - 1];
    assert.equal(last.status, 'completed');
    assert.equal(last.progress, 100);
    assert.ok(
      events.some((ev) => ev.step === 'analyze' || ev.step === 'compile' || ev.step === 'completed'),
      'Expected pipeline steps in SSE frames',
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
});

test('classifyGeminiError detects 503 UNAVAILABLE, 429 RESOURCE_EXHAUSTED, auth failures, and redacts API keys', () => {
  const err503 = classifyGeminiError(
    new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}'),
  );
  assert.equal(err503.code, 503);
  assert.equal(err503.isUnavailable, true);
  assert.equal(err503.isTransient, true);
  assert.equal(err503.isNonRetryable, false);

  const err429 = classifyGeminiError({ status: 429, message: 'RESOURCE_EXHAUSTED: Quota exceeded' });
  assert.equal(err429.code, 429);
  assert.equal(err429.isRateLimit, true);
  assert.equal(err429.isTransient, true);

  const secretLeak = sanitizeErrorMessage(
    'Request failed for https://api.example.com?key=AIzaSySecretKey1234567890abcd with AIzaSyAnotherSecret99999',
  );
  assert.equal(secretLeak.includes('AIzaSy'), false);
  assert.ok(secretLeak.includes('[REDACTED'));
});

test('computeBackoffDelayMs scales exponentially (~1.5s, ~3s, ~6s) with bounded jitter', () => {
  assert.equal(computeBackoffDelayMs(0, { rng: () => 0 }), 1500);
  assert.equal(computeBackoffDelayMs(0, { rng: () => 1 }), 1900);
  assert.equal(computeBackoffDelayMs(1, { rng: () => 0.5 }), 3200);
  assert.equal(computeBackoffDelayMs(2, { rng: () => 0.5 }), 6200);
  assert.equal(computeBackoffDelayMs(5, { maxDelayMs: 10000, maxJitterMs: 400, rng: () => 0 }), 10000);
});

test('resolveModelChain returns defaults, honors GEMINI_MODEL/GEMINI_FALLBACK_MODEL, and deduplicates', () => {
  assert.deepEqual(resolveModelChain({}), ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  assert.deepEqual(
    resolveModelChain({ GEMINI_MODEL: 'gemini-4-hydrogen', GEMINI_FALLBACK_MODEL: 'gemini-4-hydrogen' }),
    ['gemini-4-hydrogen'],
  );
  assert.deepEqual(
    resolveModelChain({ GEMINI_MODEL: 'custom-primary', GEMINI_FALLBACK_MODEL: 'custom-backup' }),
    ['custom-primary', 'custom-backup'],
  );
  assert.deepEqual(
    resolveModelChain({ GEMINI_MODEL: 'custom-primary', GEMINI_FALLBACK_MODEL: '' }),
    ['custom-primary'],
  );
});

test('runWithKeyAndModelFailover rotates keys with backoff+jitter and falls back to secondary model on persistent 503/429', async () => {
  const calls: Array<{ model: string; keyIndex: number; attempt: number }> = [];
  const sleeps: number[] = [];
  const statuses: string[] = [];
  let fakeTime = 1_000_000;

  const validJson = JSON.stringify({
    summary: '### Page 1 Summary\n- Recovered cleanly via fallback model.',
    key_points: ['Fallback preserved schema'],
    timeline_dates: [],
    historians_quotes: [],
    cheat_sheet: ['Resilient retry'],
    flashcards: [{ question: 'Did fallback work?', answer: 'Yes' }],
    practice_questions: [],
    mind_map: { label: 'Resilience', summary: 'Failover', branches: [] },
    glossary: [],
  });

  const payload = await runWithKeyAndModelFailover(
    async (_ai, model, meta) => {
      calls.push({ model, keyIndex: meta.keyIndex, attempt: meta.attempt });
      if (model === 'primary-model') {
        throw Object.assign(new Error('503 UNAVAILABLE: high demand'), { status: 503 });
      }
      // First key on fallback model hits 429, second key succeeds
      if (calls.filter((c) => c.model === 'fallback-model').length === 1) {
        throw Object.assign(new Error('429 RESOURCE_EXHAUSTED: rate limit'), { status: 429 });
      }
      return validJson;
    },
    {
      keys: ['AIzaSyFakeTestKeyOne11111', 'AIzaSyFakeTestKeyTwo22222'],
      models: ['primary-model', 'fallback-model'],
      maxAttemptsPerModel: 2,
      totalBudgetMs: 30_000,
      baseDelayMs: 1500,
      maxJitterMs: 400,
      rng: () => 0.5,
      now: () => fakeTime,
      sleep: async (ms) => {
        sleeps.push(ms);
        fakeTime += ms;
      },
      createClient: () => ({} as never),
      label: 'Chunk #1',
      onStatus: (stage) => statuses.push(stage),
    },
  );

  assert.ok(payload.summary.includes('Recovered cleanly via fallback model.'));
  assert.equal(
    calls.filter((c) => c.model === 'primary-model').length,
    4,
    'Primary model should try 2 rounds across 2 rotated keys before falling back',
  );
  assert.equal(
    calls.filter((c) => c.model === 'fallback-model').length,
    2,
    'Fallback model should rotate past 429 key to succeed on the second key',
  );
  assert.ok(
    sleeps.includes(1700),
    `Expected round exponential backoff + jitter (1700ms) in sleeps, got ${JSON.stringify(sleeps)}`,
  );
  assert.ok(
    statuses.some((s) => s.includes('fallback-model')),
    'Expected SSE status update noting backup model switch',
  );
});

test('runWithRetries backs off on transient 503/429 and skips redundant retries on FailoverExhaustedError', async () => {
  let attempts = 0;
  const delays: number[] = [];

  const recovered = await runWithRetries(
    'Chunk #2',
    async () => {
      attempts++;
      if (attempts < 3) {
        throw Object.assign(new Error('503 UNAVAILABLE'), { status: 503 });
      }
      return 'ok';
    },
    {
      maxRetries: 3,
      rng: () => 0.25,
      sleep: async (ms) => {
        delays.push(ms);
      },
    },
  );
  assert.equal(recovered, 'ok');
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [1600, 3100]);

  let exhaustedCalls = 0;
  await assert.rejects(
    runWithRetries('Chunk #3', async () => {
      exhaustedCalls++;
      throw new FailoverExhaustedError('All keys and models exhausted', 503);
    }),
    /All keys and models exhausted/,
  );
  assert.equal(exhaustedCalls, 1, 'Should not stack outer retries after FailoverExhaustedError');
});

test('CORS allows Vercel frontends, Render origin, and configured origins for fetch and SSE while rejecting untrusted origins', async () => {
  assert.equal(isAllowedCorsOrigin('https://pagiverse.vercel.app', {}), true);
  assert.equal(isAllowedCorsOrigin('https://pagiverse-git-main-team.vercel.app', {}), true);
  assert.equal(isAllowedCorsOrigin('https://pagiverse-1.onrender.com', {}), true);
  assert.equal(isAllowedCorsOrigin('http://localhost:3000', {}), true);
  assert.equal(isAllowedCorsOrigin('https://evil.example.com', {}), false);
  assert.equal(
    isAllowedCorsOrigin('https://study.customdomain.edu', {
      ALLOWED_ORIGINS: 'https://study.customdomain.edu, https://other.edu',
    }),
    true,
  );

  clearStore();
  const app = createApp({
    extractPdf: async () => ({
      totalPages: 1,
      pages: [{ page_num: 1, text: makeWords(65, 'cors') }],
    }),
    analyzeChunk: async () => ({
      summary: '### Page 1 Summary\n- CORS verified.',
      key_points: ['CORS works for fetch and SSE'],
      timeline_dates: [],
      historians_quotes: [],
      cheat_sheet: [],
      flashcards: [],
      practice_questions: [],
      mind_map: { id: 'root', label: 'CORS', summary: 'Headers', branches: [] },
      glossary: [],
    }),
    analyzeMultimodalPdf: async () => {
      throw new Error('Unexpected multimodal fallback');
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const vercelOrigin = 'https://pagiverse-web.vercel.app';
    const preflightRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'OPTIONS',
      headers: { Origin: vercelOrigin },
    });
    assert.equal(preflightRes.status, 204);
    assert.equal(preflightRes.headers.get('access-control-allow-origin'), vercelOrigin);

    const untrustedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://untrusted-site.example.org' },
    });
    assert.equal(untrustedRes.status, 200);
    assert.equal(untrustedRes.headers.get('access-control-allow-origin'), null);

    const form = new FormData();
    form.append('file', new Blob(['%PDF-1.7 cors-test'], { type: 'application/pdf' }), 'cors.pdf');
    const uploadRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { Origin: vercelOrigin },
      body: form,
    });
    assert.equal(uploadRes.status, 200);
    assert.equal(uploadRes.headers.get('access-control-allow-origin'), vercelOrigin);
    const uploaded = (await uploadRes.json()) as { id: string };

    const sseRes = await fetch(`${baseUrl}/api/document/${uploaded.id}/events`, {
      headers: { Origin: vercelOrigin },
    });
    assert.equal(sseRes.status, 200);
    assert.equal(sseRes.headers.get('access-control-allow-origin'), vercelOrigin);
    assert.ok(sseRes.headers.get('content-type')?.includes('text/event-stream'));
    await sseRes.text();
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
});

test('isCandidateGenerationModel and buildSmartModelChain filter non-text/deprecated models and prioritize fast current-gen Flash models', () => {
  assert.equal(
    isCandidateGenerationModel({
      name: 'models/gemini-4-hydrogen',
      supportedActions: ['generateContent', 'countTokens'],
    }),
    true,
  );
  assert.equal(
    isCandidateGenerationModel({
      name: 'models/gemini-embedding-2',
      supportedActions: ['embedContent'],
    }),
    false,
  );
  assert.equal(
    isCandidateGenerationModel({
      name: 'models/imagen-3.0-generate-002',
      supportedActions: ['predict'],
    }),
    false,
  );
  assert.equal(
    isCandidateGenerationModel({
      name: 'models/gemini-3.8-flash-tts',
      supportedActions: ['generateContent'],
    }),
    false,
  );
  assert.equal(
    isCandidateGenerationModel({
      name: 'models/gemini-2.0-flash',
      supportedActions: ['generateContent'],
    }),
    false,
  );

  const discovered = [
    { name: 'models/gemini-embedding-2', supportedActions: ['embedContent'] },
    { name: 'models/veo-2.0-generate-001', supportedActions: ['predictLongRunning'] },
    { name: 'models/gemini-3.8-flash-lite-tts', supportedActions: ['generateContent'] },
    { name: 'models/gemini-2.0-flash', supportedActions: ['generateContent'] },
    { name: 'models/gemini-4-neon', supportedActions: ['generateContent'] },
    { name: 'models/gemini-3.5-flash-lite', supportedActions: ['generateContent'] },
    { name: 'models/gemini-4-hydrogen', supportedActions: ['generateContent'] },
    { name: 'models/gemini-2.5-flash', supportedActions: ['generateContent'] },
  ];

  // Stale GEMINI_MODEL not present in discovered models is skipped cleanly; valid fallback + ranked discovered follow
  const chain = buildSmartModelChain({
    env: {
      GEMINI_MODEL: 'gemini-2.5-flash-deprecated-404',
      GEMINI_FALLBACK_MODEL: 'gemini-3.5-flash-lite',
    },
    discoveredModels: discovered,
  });

  assert.equal(chain[0], 'gemini-3.5-flash-lite');
  assert.equal(chain[1], 'gemini-4-hydrogen');
  assert.equal(chain[2], 'gemini-4-neon');
  assert.equal(chain[3], 'gemini-2.5-flash');
  assert.equal(chain.includes('gemini-embedding-2'), false);
  assert.equal(chain.includes('gemini-2.0-flash'), false);
  assert.equal(chain.includes('gemini-2.5-flash-deprecated-404'), false);

  // When discovery is unreachable/empty, safe fallback includes gemini-3.5-flash-lite
  const fallbackOnly = buildSmartModelChain({ env: {}, discoveredModels: [] });
  assert.deepEqual(fallbackOnly, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
});

test('discoverAvailableModels rotates keys, caches with TTL, and falls back to safe defaults when models.list() fails', async () => {
  resetModelDiscoveryCache();
  let fakeNow = 5_000_000;
  let listCalls = 0;

  const firstChain = await discoverAvailableModels({
    keys: ['AIzaSyFakeKeyOne11111', 'AIzaSyFakeKeyTwo22222'],
    env: {},
    ttlMs: 10 * 60 * 1000,
    now: () => fakeNow,
    createClient: () => ({} as never),
    logOnResolve: false,
    listModels: async () => {
      listCalls++;
      if (listCalls === 1) {
        throw Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 });
      }
      return [
        { name: 'models/gemini-3.5-flash-lite', supportedActions: ['generateContent'] },
        { name: 'models/gemini-4-hydrogen', supportedActions: ['generateContent'] },
      ];
    },
  });

  assert.equal(listCalls, 2, 'Should rotate to Key #2 after Key #1 fails models.list()');
  assert.deepEqual(firstChain, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);

  // Second call within TTL must hit cache without calling listModels again
  fakeNow += 60_000;
  const cachedChain = await discoverAvailableModels({
    keys: ['AIzaSyFakeKeyOne11111'],
    env: {},
    ttlMs: 10 * 60 * 1000,
    now: () => fakeNow,
    createClient: () => ({} as never),
    logOnResolve: false,
    listModels: async () => {
      listCalls++;
      return [];
    },
  });
  assert.equal(listCalls, 2, 'Should serve cached discovery results within TTL');
  assert.deepEqual(cachedChain, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);

  // Reset and simulate models.list() outage -> safe default includes gemini-3.5-flash-lite
  resetModelDiscoveryCache();
  const offlineChain = await discoverAvailableModels({
    keys: ['AIzaSyFakeKeyOne11111'],
    env: {},
    now: () => fakeNow,
    createClient: () => ({} as never),
    logOnResolve: false,
    listModels: async () => {
      throw new Error('ECONNRESET network unreachable');
    },
  });
  assert.ok(offlineChain.includes('gemini-3.5-flash-lite'));
});

test('runWithKeyAndModelFailover immediately marks 404 NOT_FOUND models unavailable and skips them on subsequent calls', async () => {
  resetModelDiscoveryCache();
  const invokedModels: string[] = [];
  const sleeps: number[] = [];
  let fakeNow = 8_000_000;

  const validJson = JSON.stringify({
    summary: '### Page 1 Summary\n- Succeeded on live model.',
    key_points: ['404 model skipped immediately'],
    timeline_dates: [],
    historians_quotes: [],
    cheat_sheet: [],
    flashcards: [],
    practice_questions: [],
    mind_map: { label: 'Discovery', summary: 'Live models', branches: [] },
    glossary: [],
  });

  const result1 = await runWithKeyAndModelFailover(
    async (_ai, model) => {
      invokedModels.push(model);
      if (model === 'gemini-dead-model-404') {
        throw Object.assign(new Error('404 NOT_FOUND: model is not found for API version v1beta'), {
          status: 404,
        });
      }
      return validJson;
    },
    {
      keys: ['AIzaSyFakeKeyOne11111', 'AIzaSyFakeKeyTwo22222'],
      models: ['gemini-dead-model-404', 'gemini-3.5-flash-lite'],
      maxAttemptsPerModel: 3,
      now: () => fakeNow,
      sleep: async (ms) => {
        sleeps.push(ms);
        fakeNow += ms;
      },
      createClient: () => ({} as never),
      label: 'Chunk #1',
    },
  );

  assert.ok(result1.summary.includes('Succeeded on live model.'));
  assert.deepEqual(
    invokedModels,
    ['gemini-dead-model-404', 'gemini-3.5-flash-lite'],
    'Dead 404 model must only be tried once before switching immediately to next model',
  );
  assert.equal(sleeps.length, 0, '404 model switch must not waste backoff delay');
  assert.equal(getUnavailableModelIds(() => fakeNow).has('gemini-dead-model-404'), true);

  // Subsequent call should skip the already-evicted 404 model entirely
  invokedModels.length = 0;
  await runWithKeyAndModelFailover(
    async (_ai, model) => {
      invokedModels.push(model);
      return validJson;
    },
    {
      keys: ['AIzaSyFakeKeyOne11111'],
      models: ['gemini-dead-model-404', 'gemini-3.5-flash-lite'],
      now: () => fakeNow,
      createClient: () => ({} as never),
    },
  );
  assert.deepEqual(invokedModels, ['gemini-3.5-flash-lite']);
  resetModelDiscoveryCache();
});

test('discoverAvailableModels enforces bounded timeoutPerKeyMs and discoveryBudgetMs when models.list() stalls', async () => {
  resetModelDiscoveryCache();
  let calls = 0;

  const start = Date.now();
  const chain = await discoverAvailableModels({
    keys: ['AIzaSyFakeKeyOne11111', 'AIzaSyFakeKeyTwo22222'],
    env: {},
    forceRefresh: true,
    timeoutPerKeyMs: 80,
    discoveryBudgetMs: 140,
    createClient: () => ({} as never),
    logOnResolve: false,
    listModels: () => {
      calls++;
      // Simulate an upstream network hang that never resolves on its own
      return new Promise(() => {});
    },
  });
  const elapsedMs = Date.now() - start;

  assert.ok(calls >= 1 && calls <= 2, `Expected bounded calls, got ${calls}`);
  assert.ok(elapsedMs < 1000, `Discovery stall should resolve quickly within budget, took ${elapsedMs}ms`);
  assert.ok(
    chain.includes('gemini-3.5-flash-lite'),
    'Timed-out discovery must fall back safely to chain including gemini-3.5-flash-lite',
  );
  resetModelDiscoveryCache();
});

test('resolveApiKeys parses GEMINI_API_KEYS and sanitizeErrorMessage redacts active secrets and auth headers', async () => {
  const keys = resolveApiKeys({
    GEMINI_API_KEY_PRIMARY: 'custom-primary-secret-001',
    GEMINI_API_KEYS: 'custom-secondary-secret-002, your_placeholder_key, custom-primary-secret-001',
  });
  assert.deepEqual(keys, ['custom-primary-secret-001', 'custom-secondary-secret-002']);

  const rawLeak =
    'Request failed with x-goog-api-key: custom-primary-secret-001 and ?key=secretParam123 and AIzaSyLeakTest1234567890 and Bearer tok.abc.xyz';
  const cleaned = sanitizeErrorMessage(rawLeak, keys);
  assert.equal(cleaned.includes('custom-primary-secret-001'), false);
  assert.equal(cleaned.includes('secretParam123'), false);
  assert.equal(cleaned.includes('AIzaSyLeakTest1234567890'), false);
  assert.equal(cleaned.includes('tok.abc.xyz'), false);

  // Verify runWithRetries redacts secrets before rethrowing
  await assert.rejects(
    runWithRetries(
      'Chunk #9',
      async () => {
        throw Object.assign(new Error('403 PERMISSION_DENIED for AIzaSySecretKeyLeak99999'), {
          status: 403,
        });
      },
      { maxRetries: 2 },
    ),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.equal(err.message.includes('AIzaSySecretKeyLeak99999'), false);
      assert.ok(err.message.includes('[REDACTED_KEY]'));
      return true;
    },
  );
});

test('CORS sets Vary: Origin + Access-Control-Max-Age on allowed preflight and blocks untrusted OPTIONS preflight', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const allowedPreflight = await fetch(`${baseUrl}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://pagiverse-1.onrender.com' },
    });
    assert.equal(allowedPreflight.status, 204);
    assert.equal(
      allowedPreflight.headers.get('access-control-allow-origin'),
      'https://pagiverse-1.onrender.com',
    );
    assert.equal(allowedPreflight.headers.get('vary'), 'Origin');
    assert.equal(allowedPreflight.headers.get('access-control-max-age'), '600');

    const blockedPreflight = await fetch(`${baseUrl}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://malicious.attacker.test' },
    });
    assert.equal(blockedPreflight.status, 403);
    assert.equal(blockedPreflight.headers.get('access-control-allow-origin'), null);
    assert.equal(blockedPreflight.headers.get('vary'), 'Origin');
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
});

test('resolveGroqApiKeys, resolveGroqModelChain, extractJsonObjectString, and gsk_ redaction work reliably', () => {
  const groqKeys = resolveGroqApiKeys({
    GROQ_API_KEY: 'gsk_PrimaryKeyValue123456',
    GROQ_API_KEYS: 'gsk_SecondaryKeyValue789012, your_groq_key, gsk_PrimaryKeyValue123456',
  });
  assert.deepEqual(groqKeys, ['gsk_PrimaryKeyValue123456', 'gsk_SecondaryKeyValue789012']);

  assert.deepEqual(resolveGroqModelChain({}), ['llama-3.3-70b-versatile']);
  assert.deepEqual(
    resolveGroqModelChain({
      GROQ_MODEL: 'llama-3.1-8b-instant',
      GROQ_FALLBACK_MODEL: 'llama-3.3-70b-versatile',
    }),
    ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile'],
  );

  const fenced = 'Here is the JSON:\n```json\n{"summary":"ok"}\n```';
  assert.equal(extractJsonObjectString(fenced), '{"summary":"ok"}');

  const redacted = sanitizeErrorMessage(
    'Groq rejected gsk_LiveSecretToken987654321 and Gemini AIzaSyLiveSecretToken12345',
  );
  assert.equal(redacted.includes('gsk_LiveSecretToken987654321'), false);
  assert.equal(redacted.includes('AIzaSyLiveSecretToken12345'), false);
  assert.ok(redacted.includes('[REDACTED_KEY]'));
});

test('runWithKeyAndModelFailover respects perModelBudgetMs so a 503 spike on early models does not starve later models', async () => {
  const modelsTried: string[] = [];
  let fakeNow = 2_000_000;

  const validJson = JSON.stringify({
    summary: '### Page 1 Summary\n- Succeeded on third Gemini model.',
    key_points: ['Per-model budget prevented starvation'],
    timeline_dates: [],
    historians_quotes: [],
    cheat_sheet: [],
    flashcards: [],
    practice_questions: [],
    mind_map: { label: 'Budgets', summary: 'Bounded per model', branches: [] },
    glossary: [],
  });

  const payload = await runWithKeyAndModelFailover(
    async (_ai, model) => {
      modelsTried.push(model);
      fakeNow += 3_000; // simulate slow upstream response
      if (model !== 'gemini-third-healthy') {
        throw Object.assign(new Error('503 UNAVAILABLE: high demand'), { status: 503 });
      }
      return validJson;
    },
    {
      keys: ['AIzaSyFakeKeyOne11111'],
      models: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-third-healthy'],
      maxAttemptsPerModel: 3,
      totalBudgetMs: 25_000,
      perModelBudgetMs: 4_000,
      now: () => fakeNow,
      sleep: async (ms) => {
        fakeNow += ms;
      },
      createClient: () => ({} as never),
      label: 'Chunk #1',
    },
  );

  assert.ok(payload.summary.includes('Succeeded on third Gemini model.'));
  assert.equal(
    modelsTried.filter((m) => m === 'gemini-3.5-flash-lite').length,
    2,
    'Should advance before attempt 3 once perModelBudgetMs is exhausted',
  );
  assert.equal(
    modelsTried.filter((m) => m === 'gemini-4-hydrogen').length,
    2,
    'Should advance before attempt 3 once perModelBudgetMs is exhausted',
  );
  assert.equal(modelsTried.filter((m) => m === 'gemini-third-healthy').length, 1);
});

test('generateInsightsWithGroq requests JSON from Groq chat completions and normalizes into exact AnalyticsPayload', async () => {
  let capturedUrl = '';
  let capturedModel = '';
  let capturedAuth = '';
  let capturedResponseFormat = '';

  const groqJson = JSON.stringify({
    summary: '### Page 1 Summary\n- Mitosis divides somatic cells into identical daughter nuclei.',
    key_points: ['Prophase condenses chromatin into chromosomes.'],
    timeline_dates: ['1882 - Walther Flemming coined the term mitosis.'],
    historians_quotes: ['"Omnis cellula e cellula" — Rudolf Virchow'],
    cheat_sheet: ['PMAT: Prophase, Metaphase, Anaphase, Telophase'],
    flashcards: [{ question: 'What aligns chromosomes at the equator?', answer: 'Metaphase' }],
    practice_questions: [
      {
        question: 'During which phase do sister chromatids separate?',
        options: ['Prophase', 'Metaphase', 'Anaphase', 'Telophase'],
        correct_index: 2,
        explanation: 'Sister chromatids are pulled apart to opposite poles during anaphase.',
        difficulty: 'easy',
      },
    ],
    mind_map: {
      label: 'Cell Division',
      summary: 'Stages of eukaryotic mitosis',
      branches: [
        {
          label: 'Nuclear Phases',
          summary: 'Ordered chromosome separation steps',
          page_ref: 'Page 01',
          leaves: [
            { label: 'Anaphase', summary: 'Chromatid separation', page_ref: 'Page 01' },
          ],
        },
      ],
    },
    glossary: [
      {
        term: 'Spindle Fibers',
        definition: 'Microtubule network guiding chromosome movement.',
        category: 'concept',
        page_ref: 'Page 01',
      },
    ],
  });

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input);
    const headers = (init?.headers || {}) as Record<string, string>;
    capturedAuth = headers.Authorization || '';
    const parsedBody = JSON.parse(String(init?.body || '{}')) as {
      model: string;
      response_format?: { type?: string };
    };
    capturedModel = parsedBody.model;
    capturedResponseFormat = parsedBody.response_format?.type || '';

    return new Response(
      JSON.stringify({
        choices: [{ message: { content: `\`\`\`json\n${groqJson}\n\`\`\`` } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const result = await generateInsightsWithGroq('--- PAGE 1 ---\nMitosis overview...', {
    keys: ['gsk_TestGroqSecretKey123456'],
    env: {},
    fetchFn: mockFetch,
    label: 'Chunk #1',
  });

  assert.equal(capturedUrl, GROQ_CHAT_COMPLETIONS_URL);
  assert.equal(capturedModel, 'llama-3.3-70b-versatile');
  assert.equal(capturedResponseFormat, 'json_object');
  assert.equal(capturedAuth, 'Bearer gsk_TestGroqSecretKey123456');
  assert.equal(result.mind_map.id, 'root');
  assert.equal(result.mind_map.branches[0].id, 'b-0');
  assert.equal(result.mind_map.branches[0].leaves[0].id, 'b-0-l-0');
  assert.equal(result.practice_questions.length, 1);
  assert.equal(result.glossary[0].term, 'Spindle Fibers');
});

test('runWithMultiProviderFailover seamlessly fails over from Gemini 503/429 to Groq and handles missing or failing keys safely', async () => {
  const geminiModelsCalled: string[] = [];
  const sseStatuses: string[] = [];
  let groqCalls = 0;

  const groqPayload = JSON.stringify({
    summary: '### Page 1 Summary\n- Generated seamlessly via Groq fallback.',
    key_points: ['Groq rescued Gemini 503 outage'],
    timeline_dates: [],
    historians_quotes: [],
    cheat_sheet: ['Multi-provider resilience'],
    flashcards: [{ question: 'Which fallback ran?', answer: 'Groq llama-3.3-70b-versatile' }],
    practice_questions: [],
    mind_map: { label: 'Failover', summary: 'Gemini to Groq', branches: [] },
    glossary: [],
  });

  const mockGroqFetch = (async () => {
    groqCalls++;
    return new Response(
      JSON.stringify({ choices: [{ message: { content: groqPayload } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  // 1) Gemini hits 503 across chain -> Groq fallback rescues chunk seamlessly
  const rescued = await runWithMultiProviderFailover('--- PAGE 1 ---\nStudy notes text.', {
    geminiKeys: ['AIzaSyFakeGeminiKey111111'],
    geminiModels: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
    groqKeys: ['gsk_FakeGroqKey222222222'],
    groqModels: ['llama-3.3-70b-versatile'],
    label: 'Chunk #1',
    onStatus: (s) => sseStatuses.push(s),
    geminiOptions: {
      maxAttemptsPerModel: 1,
      sleep: async () => {},
      createClient: () => ({} as never),
    },
    geminiRunner: async (_ai, model) => {
      geminiModelsCalled.push(model);
      throw Object.assign(new Error('503 UNAVAILABLE: high demand'), { status: 503 });
    },
    groqOptions: {
      fetchFn: mockGroqFetch,
      sleep: async () => {},
    },
  });

  assert.deepEqual(geminiModelsCalled, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  assert.equal(groqCalls, 1);
  assert.ok(rescued.summary.includes('Generated seamlessly via Groq fallback.'));
  assert.ok(sseStatuses.some((s) => s.includes('Groq backup AI (llama-3.3-70b-versatile)')));

  // 2) Only GROQ_API_KEY configured (no Gemini key) -> routes directly to Groq without crashing
  const groqOnly = await runWithMultiProviderFailover('--- PAGE 1 ---\nGroq only chunk.', {
    geminiKeys: [],
    groqKeys: ['gsk_FakeGroqKey222222222'],
    groqOptions: { fetchFn: mockGroqFetch, sleep: async () => {} },
  });
  assert.ok(groqOnly.summary.includes('Generated seamlessly via Groq fallback.'));

  // 3) GROQ_API_KEY absent and Gemini fails -> throws clean FailoverExhaustedError without crashing
  await assert.rejects(
    runWithMultiProviderFailover('--- PAGE 1 ---\nNo groq key.', {
      geminiKeys: ['AIzaSyFakeGeminiKey111111'],
      geminiModels: ['gemini-3.5-flash-lite'],
      groqKeys: [],
      geminiOptions: {
        maxAttemptsPerModel: 1,
        sleep: async () => {},
        createClient: () => ({} as never),
      },
      geminiRunner: async () => {
        throw Object.assign(
          new Error('429 RESOURCE_EXHAUSTED for AIzaSyFakeGeminiKey111111'),
          { status: 429 },
        );
      },
    }),
    (err: unknown) => {
      assert.ok(err instanceof FailoverExhaustedError);
      assert.equal(err.message.includes('AIzaSyFakeGeminiKey111111'), false);
      return true;
    },
  );

  // 4) Both Gemini and Groq fail -> throws sanitized FailoverExhaustedError with zero leaked keys
  const failingGroqFetch = (async () =>
    new Response(
      JSON.stringify({
        error: { message: '429 rate_limit_exceeded using gsk_FakeGroqKey222222222' },
      }),
      { status: 429, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch;

  await assert.rejects(
    runWithMultiProviderFailover('--- PAGE 1 ---\nBoth fail.', {
      geminiKeys: ['AIzaSyFakeGeminiKey111111'],
      geminiModels: ['gemini-3.5-flash-lite'],
      groqKeys: ['gsk_FakeGroqKey222222222'],
      geminiOptions: {
        maxAttemptsPerModel: 1,
        sleep: async () => {},
        createClient: () => ({} as never),
      },
      geminiRunner: async () => {
        throw Object.assign(new Error('503 UNAVAILABLE AIzaSyFakeGeminiKey111111'), {
          status: 503,
        });
      },
      groqOptions: {
        maxAttemptsPerModel: 1,
        fetchFn: failingGroqFetch,
        sleep: async () => {},
      },
    }),
    (err: unknown) => {
      assert.ok(err instanceof FailoverExhaustedError);
      assert.equal(err.message.includes('AIzaSyFakeGeminiKey111111'), false);
      assert.equal(err.message.includes('gsk_FakeGroqKey222222222'), false);
      assert.ok(err.message.includes('Gemini') && err.message.includes('Groq'));
      return true;
    },
  );

  // 5) SSE progress store redacts any accidental secret before emitting
  clearStore();
  createDocument('doc-redact-1', 'notes.pdf');
  const updated = updateDocumentProgress('doc-redact-1', {
    step: 'analyze',
    stage: 'Retrying with key gsk_LeakInSse1234567890 and AIzaSyLeakInSse1234567890',
    error: 'Failed with Bearer secret.jwt.token',
  });
  assert.ok(updated);
  assert.equal(updated.stage.includes('gsk_LeakInSse1234567890'), false);
  assert.equal(updated.stage.includes('AIzaSyLeakInSse1234567890'), false);
  assert.equal(updated.error?.includes('secret.jwt.token'), false);
});
