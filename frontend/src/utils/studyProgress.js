import { buildSummaryMap, calculateQuizScore } from './analytics.js';

export const PROGRESS_STORAGE_KEY = 'pagiverse_study_progress_v1';
export const MAX_PROGRESS_DOCS = 25;

export function createEmptyDocProgress() {
  return {
    flashcardRatings: {},
    quizAnswers: {},
    bestQuizScore: null, // 0..100 or null
    visitedNodes: [],
    reviewedPages: [],
    updatedAt: 0,
  };
}

export function normalizeDocProgress(raw) {
  if (!raw || typeof raw !== 'object') return createEmptyDocProgress();
  return {
    flashcardRatings:
      raw.flashcardRatings && typeof raw.flashcardRatings === 'object'
        ? { ...raw.flashcardRatings }
        : {},
    quizAnswers:
      raw.quizAnswers && typeof raw.quizAnswers === 'object' ? { ...raw.quizAnswers } : {},
    bestQuizScore:
      typeof raw.bestQuizScore === 'number' && Number.isFinite(raw.bestQuizScore)
        ? Math.max(0, Math.min(100, Math.round(raw.bestQuizScore)))
        : null,
    visitedNodes: Array.isArray(raw.visitedNodes)
      ? Array.from(new Set(raw.visitedNodes.filter((n) => typeof n === 'string')))
      : [],
    reviewedPages: Array.isArray(raw.reviewedPages)
      ? Array.from(new Set(raw.reviewedPages.filter((p) => typeof p === 'string')))
      : [],
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

export function loadAllStudyProgress(
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const normalized = {};
    for (const [docId, entry] of Object.entries(parsed)) {
      normalized[docId] = normalizeDocProgress(entry);
    }
    return normalized;
  } catch {
    return {};
  }
}

/**
 * Saves per-document study progress with LRU cap and automatic oldest-entry
 * eviction if QuotaExceededError occurs.
 */
export function saveAllStudyProgress(
  progressMap,
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  maxDocs = MAX_PROGRESS_DOCS,
) {
  const entries = Object.entries(progressMap || {})
    .map(([id, entry]) => [id, normalizeDocProgress(entry)])
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
    .slice(0, Math.max(1, maxDocs));

  if (!storage) {
    return Object.fromEntries(entries);
  }

  let candidate = [...entries];
  while (candidate.length > 0) {
    const obj = Object.fromEntries(candidate);
    try {
      storage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(obj));
      return obj;
    } catch {
      // Evict least-recently-updated document progress entry and retry
      candidate = candidate.slice(0, -1);
    }
  }

  try {
    storage.removeItem(PROGRESS_STORAGE_KEY);
  } catch {
    // Ignore storage restriction errors
  }
  return {};
}

/**
 * Computes Study Readiness metrics and weak-spot counts for a document.
 */
export function computeStudyReadiness(analytics, docProgress) {
  const progress = normalizeDocProgress(docProgress);
  if (!analytics || typeof analytics !== 'object') {
    return {
      readinessPct: 0,
      pagesReviewed: 0,
      totalPages: 0,
      flashcardsMastered: 0,
      totalFlashcards: 0,
      weakFlashcardCount: 0,
      quizAnswered: 0,
      quizCorrect: 0,
      totalQuiz: 0,
      quizAccuracy: 0,
      bestQuizScore: progress.bestQuizScore,
      missedQuizCount: 0,
      totalWeakSpots: 0,
    };
  }

  const summaryMap = buildSummaryMap(analytics.summary);
  const pageHeaders = Object.keys(summaryMap).filter((h) => summaryMap[h]?.length > 0);
  const totalPages = pageHeaders.length;
  const pagesReviewed = pageHeaders.filter((h) => progress.reviewedPages.includes(h)).length;

  const flashcards = Array.isArray(analytics.flashcards) ? analytics.flashcards : [];
  const totalFlashcards = flashcards.length;
  let flashcardsMastered = 0;
  let weakFlashcardCount = 0;
  flashcards.forEach((card, idx) => {
    const key = String(card?.question || '').trim() || `card-${idx}`;
    const rating = progress.flashcardRatings[key];
    if (rating === 'mastered') flashcardsMastered++;
    else if (rating === 'again') weakFlashcardCount++;
  });

  const questions = (Array.isArray(analytics.practice_questions)
    ? analytics.practice_questions
    : []
  ).map((q, idx) => ({
    ...q,
    id: String(q?.question || '').trim() || `quiz-${idx}`,
  }));
  const quizStats = calculateQuizScore(questions, progress.quizAnswers);
  const missedQuizCount = Math.max(0, quizStats.answered - quizStats.correct);

  // Weighted readiness across available dimensions
  const segments = [];
  if (totalPages > 0) {
    segments.push({ weight: 0.25, ratio: pagesReviewed / totalPages });
  }
  if (totalFlashcards > 0) {
    segments.push({ weight: 0.4, ratio: flashcardsMastered / totalFlashcards });
  }
  if (quizStats.total > 0) {
    const bestRatio =
      progress.bestQuizScore !== null
        ? progress.bestQuizScore / 100
        : quizStats.correct / quizStats.total;
    segments.push({
      weight: 0.35,
      ratio: Math.max(bestRatio, quizStats.correct / quizStats.total),
    });
  }

  const totalWeight = segments.reduce((sum, s) => sum + s.weight, 0);
  const readinessPct =
    totalWeight > 0
      ? Math.round(
          (segments.reduce((sum, s) => sum + s.weight * s.ratio, 0) / totalWeight) * 100,
        )
      : 0;

  return {
    readinessPct,
    pagesReviewed,
    totalPages,
    flashcardsMastered,
    totalFlashcards,
    weakFlashcardCount,
    quizAnswered: quizStats.answered,
    quizCorrect: quizStats.correct,
    totalQuiz: quizStats.total,
    quizAccuracy: quizStats.accuracy,
    bestQuizScore: progress.bestQuizScore,
    missedQuizCount,
    totalWeakSpots: weakFlashcardCount + missedQuizCount,
  };
}
