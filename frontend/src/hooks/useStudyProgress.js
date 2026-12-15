import { useState, useCallback } from 'react';
import {
  createEmptyDocProgress,
  loadAllStudyProgress,
  normalizeDocProgress,
  saveAllStudyProgress,
} from '../utils/studyProgress.js';

/**
 * React hook managing persistent per-document study progress across sessions:
 * flashcard ratings, quiz answers & best score, visited mind-map nodes, and reviewed pages.
 */
export function useStudyProgress() {
  const [allProgress, setAllProgress] = useState(() => loadAllStudyProgress());

  const updateDoc = useCallback((docId, updater) => {
    if (!docId) return;
    setAllProgress((prev) => {
      const current = normalizeDocProgress(prev[docId]);
      const nextDoc = {
        ...normalizeDocProgress(updater(current)),
        updatedAt: Date.now(),
      };
      const nextMap = { ...prev, [docId]: nextDoc };
      return saveAllStudyProgress(nextMap);
    });
  }, []);

  const getDocProgress = useCallback(
    (docId) => {
      if (!docId) return createEmptyDocProgress();
      return normalizeDocProgress(allProgress[docId]);
    },
    [allProgress],
  );

  const setFlashcardRating = useCallback(
    (docId, cardKey, rating) => {
      updateDoc(docId, (doc) => ({
        ...doc,
        flashcardRatings: {
          ...doc.flashcardRatings,
          [cardKey]: rating,
        },
      }));
    },
    [updateDoc],
  );

  const resetFlashcardProgress = useCallback(
    (docId) => {
      updateDoc(docId, (doc) => ({
        ...doc,
        flashcardRatings: {},
      }));
    },
    [updateDoc],
  );

  const setQuizAnswer = useCallback(
    (docId, questionId, optionIndex, nextAccuracyIfComplete = null) => {
      updateDoc(docId, (doc) => {
        const nextAnswers = { ...doc.quizAnswers, [questionId]: optionIndex };
        let nextBest = doc.bestQuizScore;
        if (typeof nextAccuracyIfComplete === 'number') {
          nextBest =
            nextBest === null
              ? nextAccuracyIfComplete
              : Math.max(nextBest, nextAccuracyIfComplete);
        }
        return {
          ...doc,
          quizAnswers: nextAnswers,
          bestQuizScore: nextBest,
        };
      });
    },
    [updateDoc],
  );

  const clearQuizAnswers = useCallback(
    (docId, keysToClear = null) => {
      updateDoc(docId, (doc) => {
        if (!keysToClear) {
          return { ...doc, quizAnswers: {} };
        }
        const nextAnswers = { ...doc.quizAnswers };
        for (const key of keysToClear) {
          delete nextAnswers[key];
        }
        return { ...doc, quizAnswers: nextAnswers };
      });
    },
    [updateDoc],
  );

  const markNodeVisited = useCallback(
    (docId, nodeId) => {
      if (!nodeId) return;
      updateDoc(docId, (doc) => {
        if (doc.visitedNodes.includes(nodeId)) return doc;
        return {
          ...doc,
          visitedNodes: [...doc.visitedNodes, nodeId],
        };
      });
    },
    [updateDoc],
  );

  const togglePageReviewed = useCallback(
    (docId, pageHeader) => {
      if (!pageHeader) return;
      updateDoc(docId, (doc) => {
        const exists = doc.reviewedPages.includes(pageHeader);
        return {
          ...doc,
          reviewedPages: exists
            ? doc.reviewedPages.filter((p) => p !== pageHeader)
            : [...doc.reviewedPages, pageHeader],
        };
      });
    },
    [updateDoc],
  );

  const deleteDocProgress = useCallback((docId) => {
    if (!docId) return;
    setAllProgress((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, docId)) return prev;
      const next = { ...prev };
      delete next[docId];
      return saveAllStudyProgress(next);
    });
  }, []);

  const clearAllProgress = useCallback(() => {
    setAllProgress(saveAllStudyProgress({}));
  }, []);

  return {
    allProgress,
    getDocProgress,
    setFlashcardRating,
    resetFlashcardProgress,
    setQuizAnswer,
    clearQuizAnswers,
    markNodeVisited,
    togglePageReviewed,
    deleteDocProgress,
    clearAllProgress,
  };
}
