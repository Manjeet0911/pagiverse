import test from 'node:test';
import assert from 'node:assert/strict';
import { jsPDF } from 'jspdf';
import {
  estimateAnalysisTime,
  formatFileSize,
  inspectPdfBytes,
} from './pdfPreflight.js';
import {
  computeStudyReadiness,
  loadAllStudyProgress,
  saveAllStudyProgress,
} from './studyProgress.js';
import { SAMPLE_STUDY_KITS } from '../data/sampleStudyKits.js';

test('inspectPdfBytes validates genuine jsPDF buffers and estimates page count', () => {
  const doc = new jsPDF();
  doc.text('Page 1 content', 10, 20);
  doc.addPage();
  doc.text('Page 2 content', 10, 20);
  doc.addPage();
  doc.text('Page 3 content', 10, 20);
  const bytes = new Uint8Array(doc.output('arraybuffer'));

  const result = inspectPdfBytes(bytes, 'lecture.pdf');
  assert.equal(result.valid, true);
  assert.equal(result.pageCount, 3);
  assert.equal(result.estimatedTime, '~10–15s');
  assert.equal(result.exceedsMultimodalLimit, false);
});

test('inspectPdfBytes rejects non-PDF buffers and flags files over 20 MB', () => {
  const invalid = inspectPdfBytes(new TextEncoder().encode('<html>fake</html>'), 'fake.pdf');
  assert.equal(invalid.valid, false);
  assert.ok(invalid.reason.includes('%PDF-'));

  const largeBytes = new TextEncoder().encode('%PDF-1.7 /Type /Page /Type /Page');
  const huge = inspectPdfBytes(largeBytes, 'big.pdf', 25 * 1024 * 1024);
  assert.equal(huge.valid, true);
  assert.equal(huge.exceedsMultimodalLimit, true);
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(12 * 1024), '12 KB');
  assert.equal(estimateAnalysisTime(35, 10 * 1024 * 1024), '~30–50s');
});

test('saveAllStudyProgress evicts least-recently-updated docs on QuotaExceededError', () => {
  let stored = '';
  const mockStorage = {
    getItem() {
      return stored || null;
    },
    setItem(_key, value) {
      if (value.length > 260) {
        throw new Error('QuotaExceededError');
      }
      stored = value;
    },
    removeItem() {
      stored = '';
    },
  };

  const saved = saveAllStudyProgress(
    {
      oldDoc: { reviewedPages: ['PAGE 01 INSIGHTS'], updatedAt: 100 },
      newestDoc: { reviewedPages: ['PAGE 01 INSIGHTS'], updatedAt: 900 },
      midDoc: { reviewedPages: ['PAGE 01 INSIGHTS'], updatedAt: 500 },
    },
    mockStorage,
  );

  const keys = Object.keys(saved);
  assert.ok(keys.includes('newestDoc'), 'Most recently updated doc must be retained');
  assert.ok(!keys.includes('oldDoc'), 'Oldest doc should be evicted under quota pressure');

  const reloaded = loadAllStudyProgress(mockStorage);
  assert.deepEqual(Object.keys(reloaded), keys);
});

test('computeStudyReadiness calculates readiness percentage and weak-spot counts accurately', () => {
  const kit = SAMPLE_STUDY_KITS[0];
  const q1 = kit.analytics.practice_questions[0];
  const q2 = kit.analytics.practice_questions[1];
  const card1 = kit.analytics.flashcards[0];
  const card2 = kit.analytics.flashcards[1];

  const metrics = computeStudyReadiness(kit.analytics, {
    reviewedPages: ['PAGE 01 INSIGHTS', 'PAGE 02 INSIGHTS'],
    flashcardRatings: {
      [card1.question]: 'mastered',
      [card2.question]: 'again',
    },
    quizAnswers: {
      [q1.question]: q1.correct_index,
      [q2.question]: (q2.correct_index + 1) % 4,
    },
    bestQuizScore: 60,
  });

  assert.equal(metrics.pagesReviewed, 2);
  assert.equal(metrics.totalPages, 4);
  assert.equal(metrics.flashcardsMastered, 1);
  assert.equal(metrics.weakFlashcardCount, 1);
  assert.equal(metrics.quizCorrect, 1);
  assert.equal(metrics.missedQuizCount, 1);
  assert.equal(metrics.totalWeakSpots, 2);
  assert.equal(metrics.bestQuizScore, 60);
  assert.ok(metrics.readinessPct > 0 && metrics.readinessPct <= 100);
});

test('all 3 SAMPLE_STUDY_KITS include complete study payload fields including mind_map and glossary', () => {
  assert.equal(SAMPLE_STUDY_KITS.length, 3);
  for (const kit of SAMPLE_STUDY_KITS) {
    assert.ok(kit.id && kit.title && kit.filename);
    const a = kit.analytics;
    assert.ok(a.summary.includes('### Page 1 Summary'));
    assert.ok(a.key_points.length >= 4);
    assert.ok(a.timeline_dates.length >= 3);
    assert.ok(a.flashcards.length >= 5);
    assert.ok(a.practice_questions.length >= 5);
    assert.ok(a.mind_map && a.mind_map.label && Array.isArray(a.mind_map.branches) && a.mind_map.branches.length >= 3);
    assert.ok(Array.isArray(a.glossary) && a.glossary.length >= 5);
  }
});
