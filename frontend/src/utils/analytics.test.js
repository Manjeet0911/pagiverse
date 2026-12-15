import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnkiCsvContent,
  buildSummaryMap,
  calculateQuizScore,
  detectDomainHeaders,
  filterAnalyticsByQuery,
  formatSectionAsMarkdown,
  saveHistoryWithQuotaProtection,
  shuffleArray,
} from './analytics.js';

test('buildSummaryMap groups markdown page headers into padded PAGE XX INSIGHTS buckets', () => {
  const summary = `
### Page 1 Summary
- Core concept alpha
- Core concept beta

### Page 12 Summary
* Final synthesis point
`;

  const map = buildSummaryMap(summary);
  assert.deepEqual(Object.keys(map), ['PAGE 01 INSIGHTS', 'PAGE 12 INSIGHTS']);
  assert.deepEqual(map['PAGE 01 INSIGHTS'], ['Core concept alpha', 'Core concept beta']);
  assert.deepEqual(map['PAGE 12 INSIGHTS'], ['Final synthesis point']);
});

test('buildSummaryMap falls back to PAGE 01 INSIGHTS when no page headers are present', () => {
  const map = buildSummaryMap('- Line one\n- Line two');
  assert.deepEqual(map, { 'PAGE 01 INSIGHTS': ['Line one', 'Line two'] });
});

test('detectDomainHeaders adapts Tab 3 & Tab 4 headers by detected academic domain', () => {
  assert.equal(
    detectDomainHeaders({ summary: 'Big-O sorting algorithm complexity' }).tab3Title,
    'Model & Algorithm Evolution',
  );
  assert.equal(
    detectDomainHeaders({ summary: 'Discrete math induction theorem proof' }).tab4Title,
    'Axioms, Theorems & Corollaries',
  );
  assert.equal(
    detectDomainHeaders({ summary: 'Operating system kernel process scheduling' }).tab3Title,
    'System State Chronology',
  );
  assert.equal(
    detectDomainHeaders({ summary: 'Modern Indian history and treaties' }).tab3Title,
    'Timeline & Chronology',
  );
});

test('saveHistoryWithQuotaProtection caps items and evicts oldest on QuotaExceededError', () => {
  let savedPayload = '';
  const mockStorage = {
    setItem(_key, value) {
      if (value.length > 60) {
        throw new Error('QuotaExceededError');
      }
      savedPayload = value;
    },
    removeItem() {
      savedPayload = '';
    },
  };

  const items = [
    { id: '1', filename: 'newest.pdf' },
    { id: '2', filename: 'middle.pdf' },
    { id: '3', filename: 'oldest.pdf' },
  ];

  const kept = saveHistoryWithQuotaProtection(items, mockStorage, 3);
  assert.ok(kept.length >= 1 && kept.length < 3, 'Should evict oldest items until payload fits');
  assert.equal(kept[0].id, '1');
  assert.equal(JSON.parse(savedPayload).length, kept.length);
});

test('filterAnalyticsByQuery filters across summaries, lists, and flashcards', () => {
  const data = {
    summary: '### Page 1 Summary\n- Merge Sort uses O(n log n)\n- Heap Sort uses binary heap',
    key_points: ['Merge Sort is stable', 'Quicksort is in-place'],
    timeline_dates: ['1945 - Merge Sort', '1959 - Quicksort'],
    historians_quotes: ['Knuth on optimization'],
    cheat_sheet: ['Merge Sort O(n log n)'],
    flashcards: [
      { question: 'Merge Sort time?', answer: 'O(n log n)' },
      { question: 'Quicksort worst case?', answer: 'O(n^2)' },
    ],
  };

  const filtered = filterAnalyticsByQuery(data, 'merge');
  assert.deepEqual(filtered.summaryMap['PAGE 01 INSIGHTS'], ['Merge Sort uses O(n log n)']);
  assert.deepEqual(filtered.key_points, ['Merge Sort is stable']);
  assert.deepEqual(filtered.timeline_dates, ['1945 - Merge Sort']);
  assert.equal(filtered.flashcards.length, 1);
  assert.equal(filtered.flashcards[0].question, 'Merge Sort time?');
});

test('formatSectionAsMarkdown produces clean markdown for active tabs', () => {
  const filtered = filterAnalyticsByQuery(
    {
      summary: '### Page 1 Summary\n- First bullet\n- Second bullet',
      key_points: [],
      timeline_dates: [],
      historians_quotes: [],
      cheat_sheet: [],
      flashcards: [{ question: 'Q?', answer: 'A!' }],
    },
    '',
  );

  const summaryMd = formatSectionAsMarkdown('summary', filtered, detectDomainHeaders(null), 'notes.pdf');
  assert.ok(summaryMd.includes('# notes.pdf'));
  assert.ok(summaryMd.includes('### PAGE 01 INSIGHTS'));
  assert.ok(summaryMd.includes('- First bullet'));

  const flashMd = formatSectionAsMarkdown('flashcards', filtered, detectDomainHeaders(null));
  assert.ok(flashMd.includes('**Q1:** Q?'));
  assert.ok(flashMd.includes('**A:** A!'));
});

test('buildAnkiCsvContent adds UTF-8 BOM and escapes double quotes properly', () => {
  const csv = buildAnkiCsvContent([
    { question: 'Define "Big-O"', answer: 'Upper bound, asymptotic' },
  ]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.equal(csv.slice(1), '"Define ""Big-O""","Upper bound, asymptotic"');
});

test('filterAnalyticsByQuery and formatSectionAsMarkdown handle practice_questions cleanly', () => {
  const sample = {
    summary: '',
    key_points: [],
    timeline_dates: [],
    historians_quotes: [],
    cheat_sheet: [],
    flashcards: [],
    practice_questions: [
      {
        question: 'Which data structure gives O(1) lookup?',
        options: ['Linked List', 'Hash Table', 'Binary Tree', 'Stack'],
        correct_index: 1,
        explanation: 'Hash tables compute bucket addresses directly.',
        difficulty: 'easy',
      },
      {
        question: 'What is Dijkstra time with a binary heap?',
        options: ['O(V^2)', 'O((V+E) log V)', 'O(V)', 'O(1)'],
        correct_index: 1,
        explanation: 'Priority queue extracts min V times and relaxes E edges.',
        difficulty: 'hard',
      },
    ],
  };

  const filtered = filterAnalyticsByQuery(sample, 'hash');
  assert.equal(filtered.practice_questions.length, 1);
  assert.equal(filtered.practice_questions[0].difficulty, 'easy');

  const md = formatSectionAsMarkdown('quiz', filtered, detectDomainHeaders(null), 'dsa.pdf');
  assert.ok(md.includes('## Practice Quiz'));
  assert.ok(md.includes('**Answer:** B. Hash Table'));
  assert.ok(md.includes('**Explanation:** Hash tables compute bucket addresses directly.'));
});

test('calculateQuizScore computes live score and accuracy percentage accurately', () => {
  const questions = [
    { id: 'q1', question: 'Q1', correct_index: 1 },
    { id: 'q2', question: 'Q2', correct_index: 0 },
    { id: 'q3', question: 'Q3', correct_index: 3 },
  ];

  assert.deepEqual(calculateQuizScore(questions, {}), {
    total: 3,
    answered: 0,
    correct: 0,
    accuracy: 0,
  });

  assert.deepEqual(calculateQuizScore(questions, { q1: 1, q2: 2 }), {
    total: 3,
    answered: 2,
    correct: 1,
    accuracy: 50,
  });

  assert.deepEqual(calculateQuizScore(questions, { q1: 1, q2: 0, q3: 3 }), {
    total: 3,
    answered: 3,
    correct: 3,
    accuracy: 100,
  });
});

test('shuffleArray returns a new permutation without mutating the source array', () => {
  const source = [1, 2, 3, 4, 5];
  const shuffled = shuffleArray(source, () => 0);
  assert.deepEqual(source, [1, 2, 3, 4, 5]);
  assert.equal(shuffled.length, 5);
  assert.deepEqual([...shuffled].sort((a, b) => a - b), [1, 2, 3, 4, 5]);
  assert.notDeepEqual(shuffled, source);
});
