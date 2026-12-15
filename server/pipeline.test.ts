import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { jsPDF } from 'jspdf';
import {
  aggregateInsights,
  countWords,
  deduplicateFlashcards,
  deduplicateGlossary,
  deduplicatePracticeQuestions,
  deduplicateStrings,
  extractChronologicalYear,
  isValidPdfBuffer,
  mergeMindMaps,
  packPagesByCharBudget,
  resolveApiKeys,
  runWithConcurrency,
  shouldUseMultimodalFallback,
  sortTimelineChronologically,
} from './pipeline.ts';
import { extractTextFromPdfBuffer } from './gemini.ts';
import { createApp } from './app.ts';
import { clearStore } from './store.ts';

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
