import { useState, useMemo } from 'react';
import {
  CheckCircle2,
  XCircle,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Award,
  Lightbulb,
  RefreshCw,
} from 'lucide-react';
import { calculateQuizScore } from '../utils/analytics.js';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

const DIFFICULTY_STYLES = {
  easy: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  medium: 'bg-amber-100 text-amber-800 border-amber-200',
  hard: 'bg-rose-100 text-rose-800 border-rose-200',
};

export default function PracticeQuiz({
  questions = [],
  searchQuery = '',
  persistedAnswers,
  onSelectAnswer,
  onClearAnswers,
  initialMissedKeys = null,
}) {
  const [difficultyFilter, setDifficultyFilter] = useState('all'); // 'all' | 'easy' | 'medium' | 'hard'
  const [missedOnlyKeys, setMissedOnlyKeys] = useState(() =>
    Array.isArray(initialMissedKeys) && initialMissedKeys.length > 0
      ? new Set(initialMissedKeys)
      : null,
  );
  const [localAnswers, setLocalAnswers] = useState({});
  const [currentIndex, setCurrentIndex] = useState(0);

  const answers = persistedAnswers ?? localAnswers;

  const keyedQuestions = useMemo(
    () =>
      (Array.isArray(questions) ? questions : []).map((q, idx) => ({
        ...q,
        id: String(q?.question || '').trim() || `quiz-${idx}`,
        difficulty: q.difficulty || 'medium',
      })),
    [questions],
  );

  const countsByDifficulty = useMemo(() => {
    const counts = { all: keyedQuestions.length, easy: 0, medium: 0, hard: 0 };
    for (const q of keyedQuestions) {
      if (q.difficulty === 'easy') counts.easy++;
      else if (q.difficulty === 'hard') counts.hard++;
      else counts.medium++;
    }
    return counts;
  }, [keyedQuestions]);

  const activeQuestions = useMemo(() => {
    let list = keyedQuestions;
    if (missedOnlyKeys) {
      list = list.filter((q) => missedOnlyKeys.has(q.id));
    } else if (difficultyFilter !== 'all') {
      list = list.filter((q) => q.difficulty === difficultyFilter);
    }
    return list;
  }, [keyedQuestions, difficultyFilter, missedOnlyKeys]);

  const stats = useMemo(
    () => calculateQuizScore(activeQuestions, answers),
    [activeQuestions, answers],
  );

  const missedQuestions = useMemo(
    () =>
      activeQuestions.filter(
        (q) =>
          Object.prototype.hasOwnProperty.call(answers, q.id) &&
          answers[q.id] !== q.correct_index,
      ),
    [activeQuestions, answers],
  );

  const safeIndex = Math.min(currentIndex, Math.max(0, activeQuestions.length - 1));
  const activeQuestion = activeQuestions[safeIndex] || null;
  const allAnswered = activeQuestions.length > 0 && stats.answered === activeQuestions.length;

  const handleSelectOption = (optionIndex) => {
    if (!activeQuestion) return;
    if (Object.prototype.hasOwnProperty.call(answers, activeQuestion.id)) return;
    const nextAnswers = { ...answers, [activeQuestion.id]: optionIndex };
    const nextOverall = calculateQuizScore(keyedQuestions, nextAnswers);
    const accuracyIfComplete =
      nextOverall.total > 0 && nextOverall.answered === nextOverall.total
        ? nextOverall.accuracy
        : null;

    if (onSelectAnswer) {
      onSelectAnswer(activeQuestion.id, optionIndex, accuracyIfComplete);
    } else {
      setLocalAnswers(nextAnswers);
    }
  };

  const handleDifficultyChange = (level) => {
    setDifficultyFilter(level);
    setMissedOnlyKeys(null);
    setCurrentIndex(0);
  };

  const handleRetryMissed = () => {
    if (missedQuestions.length === 0) return;
    const missedIds = missedQuestions.map((q) => q.id);
    const missedSet = new Set(missedIds);
    if (onClearAnswers) {
      onClearAnswers(missedIds);
    } else {
      setLocalAnswers((prev) => {
        const next = { ...prev };
        for (const id of missedSet) {
          delete next[id];
        }
        return next;
      });
    }
    setMissedOnlyKeys(missedSet);
    setCurrentIndex(0);
  };

  const handleRestartQuiz = () => {
    if (onClearAnswers) {
      onClearAnswers(null);
    } else {
      setLocalAnswers({});
    }
    setMissedOnlyKeys(null);
    setDifficultyFilter('all');
    setCurrentIndex(0);
  };

  if (keyedQuestions.length === 0) {
    return (
      <div className="py-12 text-center space-y-2">
        <p className="text-xs font-semibold text-slate-500">
          {searchQuery
            ? `No practice questions matched "${searchQuery}".`
            : 'No practice questions available for this document yet.'}
        </p>
        {!searchQuery && (
          <p className="text-[11px] font-medium text-slate-400 max-w-sm mx-auto">
            Re-upload this PDF to generate interactive multiple-choice questions with instant rationale.
          </p>
        )}
      </div>
    );
  }

  const selectedOption = activeQuestion ? answers[activeQuestion.id] : undefined;
  const isAnswered = selectedOption !== undefined;

  return (
    <div className="space-y-6">
      {/* Top Filter & Score Bar */}
      <div className="bg-teal-50/50 border border-teal-200/80 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter quiz by difficulty">
          {(['all', 'easy', 'medium', 'hard']).map((level) => {
            const count = countsByDifficulty[level];
            const isSelected = !missedOnlyKeys && difficultyFilter === level;
            return (
              <button
                key={level}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleDifficultyChange(level)}
                disabled={level !== 'all' && count === 0}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isSelected
                    ? 'bg-teal-600 border-teal-600 text-white shadow-sm'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-teal-300 hover:text-teal-800'
                }`}
              >
                {level} ({count})
              </button>
            );
          })}
          {missedOnlyKeys && (
            <span className="text-xs font-bold px-3 py-1.5 rounded-xl bg-rose-100 text-rose-800 border border-rose-200">
              Retrying Missed ({activeQuestions.length})
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2 bg-white border border-teal-200 rounded-xl px-3.5 py-1.5 text-xs font-bold text-slate-700 tabular-nums">
            <Award size={14} className="text-teal-600" />
            <span>
              Score: {stats.correct} / {stats.answered}
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-teal-700">{stats.accuracy}%</span>
          </div>

          {stats.answered > 0 && !allAnswered && (
            <button
              type="button"
              onClick={handleRestartQuiz}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-rose-600 bg-white border border-slate-200 hover:border-rose-200 px-3 py-1.5 rounded-xl transition-all cursor-pointer"
            >
              <RotateCcw size={13} /> Restart Quiz
            </button>
          )}
        </div>
      </div>

      {/* Completion Summary Banner */}
      {allAnswered && (
        <div className="bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-extrabold text-emerald-950">
              Quiz Complete — {stats.correct} of {stats.total} Correct ({stats.accuracy}%)
            </h3>
            <p className="text-xs font-medium text-emerald-800">
              {missedQuestions.length === 0
                ? 'Perfect accuracy across this question set!'
                : `You missed ${missedQuestions.length} ${missedQuestions.length === 1 ? 'question' : 'questions'}. Review explanations below or retry just the missed ones.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {missedQuestions.length > 0 && (
              <button
                type="button"
                onClick={handleRetryMissed}
                className="inline-flex items-center gap-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 rounded-xl shadow-sm transition-all cursor-pointer"
              >
                <RefreshCw size={13} /> Retry Missed Questions ({missedQuestions.length})
              </button>
            )}
            <button
              type="button"
              onClick={handleRestartQuiz}
              className="inline-flex items-center gap-1.5 text-xs font-bold bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 px-4 py-2 rounded-xl transition-all cursor-pointer"
            >
              <RotateCcw size={13} /> Restart Quiz
            </button>
          </div>
        </div>
      )}

      {/* Active Question Card */}
      {activeQuestion && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 shadow-sm space-y-6">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-slate-400">
              Question {safeIndex + 1} of {activeQuestions.length}
            </span>
            <span
              className={`text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                DIFFICULTY_STYLES[activeQuestion.difficulty] || DIFFICULTY_STYLES.medium
              }`}
            >
              {activeQuestion.difficulty}
            </span>
          </div>

          <h3 className="text-base sm:text-[17px] font-bold text-slate-900 leading-snug">
            {activeQuestion.question}
          </h3>

          {/* 4 Options */}
          <div className="grid grid-cols-1 gap-2.5">
            {(activeQuestion.options || []).map((optionText, optIdx) => {
              const isSelected = selectedOption === optIdx;
              const isCorrectOption = optIdx === activeQuestion.correct_index;

              let optionClasses =
                'bg-slate-50/70 border-slate-200 text-slate-800 hover:border-teal-400 hover:bg-teal-50/40';
              if (isAnswered) {
                if (isCorrectOption) {
                  optionClasses = 'bg-emerald-50 border-emerald-400 text-emerald-950 ring-1 ring-emerald-200';
                } else if (isSelected && !isCorrectOption) {
                  optionClasses = 'bg-rose-50 border-rose-400 text-rose-950 ring-1 ring-rose-200';
                } else {
                  optionClasses = 'bg-slate-50/40 border-slate-200/70 text-slate-400';
                }
              }

              return (
                <button
                  key={optIdx}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => handleSelectOption(optIdx)}
                  className={`w-full text-left flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl border-2 transition-all ${
                    isAnswered ? 'cursor-default' : 'cursor-pointer active:scale-[0.995]'
                  } ${optionClasses}`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-lg text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 ${
                        isAnswered && isCorrectOption
                          ? 'bg-emerald-600 text-white'
                          : isAnswered && isSelected
                            ? 'bg-rose-600 text-white'
                            : 'bg-white border border-slate-200 text-slate-600'
                      }`}
                    >
                      {OPTION_LETTERS[optIdx] || optIdx + 1}
                    </span>
                    <span className="text-[14.5px] font-medium leading-relaxed">{optionText}</span>
                  </div>

                  {isAnswered && isCorrectOption && (
                    <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                  )}
                  {isAnswered && isSelected && !isCorrectOption && (
                    <XCircle size={18} className="text-rose-600 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Instant Explanation Reveal */}
          {isAnswered && (
            <div
              className={`rounded-xl border p-4 flex items-start gap-3 ${
                selectedOption === activeQuestion.correct_index
                  ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50/70 border-amber-200 text-amber-950'
              }`}
            >
              <Lightbulb
                size={18}
                className={`shrink-0 mt-0.5 ${
                  selectedOption === activeQuestion.correct_index ? 'text-emerald-600' : 'text-amber-600'
                }`}
              />
              <div className="space-y-1 text-xs sm:text-[13.5px]">
                <p className="font-extrabold">
                  {selectedOption === activeQuestion.correct_index
                    ? 'Correct!'
                    : `Incorrect — Correct Answer: ${OPTION_LETTERS[activeQuestion.correct_index] || 'A'}`}
                </p>
                <p className="font-medium leading-relaxed opacity-90">{activeQuestion.explanation}</p>
              </div>
            </div>
          )}

          {/* Question Stepper Footer */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pt-3 border-t border-slate-100 gap-3">
            <div className="flex items-center justify-between sm:contents gap-2">
              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                disabled={safeIndex === 0}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:border-teal-300 hover:text-teal-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer sm:order-1"
              >
                <ChevronLeft size={14} /> Previous
              </button>

              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => Math.min(activeQuestions.length - 1, prev + 1))}
                disabled={safeIndex >= activeQuestions.length - 1}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer sm:order-3"
              >
                Next <ChevronRight size={14} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:order-2">
              {activeQuestions.map((q, idx) => {
                const ans = answers[q.id];
                const answered = ans !== undefined;
                const correct = answered && ans === q.correct_index;
                const isCurrent = idx === safeIndex;

                return (
                  <button
                    key={q.id}
                    type="button"
                    aria-label={`Go to question ${idx + 1}`}
                    aria-current={isCurrent ? 'step' : undefined}
                    onClick={() => setCurrentIndex(idx)}
                    className={`w-7 h-7 rounded-lg text-[11px] font-bold transition-all cursor-pointer border ${
                      isCurrent
                        ? 'bg-teal-600 border-teal-600 text-white shadow-sm'
                        : answered
                          ? correct
                            ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                            : 'bg-rose-100 border-rose-300 text-rose-800'
                          : 'bg-slate-50 border-slate-200 text-slate-500 hover:border-teal-300'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
