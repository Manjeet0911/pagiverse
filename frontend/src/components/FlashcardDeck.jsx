import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Shuffle,
  RotateCcw,
  LayoutGrid,
  Layers,
  CheckCircle2,
  Filter,
} from 'lucide-react';
import { shuffleArray } from '../utils/analytics.js';

const ANSWER_PASTELS = [
  'bg-sky-50/90 border-sky-200 text-sky-950',
  'bg-emerald-50/90 border-emerald-200 text-emerald-950',
  'bg-amber-50/90 border-amber-200 text-amber-950',
  'bg-purple-50/90 border-purple-200 text-purple-950',
  'bg-rose-50/90 border-rose-200 text-rose-950',
  'bg-teal-50/90 border-teal-200 text-teal-950',
];

const RATING_BADGES = {
  again: { label: 'Needs Review', cls: 'bg-rose-100 text-rose-700 border-rose-200' },
  good: { label: 'Good', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  mastered: { label: 'Mastered', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
};

function FlipCard({ card, index, flipped, onToggle, rating, tall = false }) {
  const answerColor = ANSWER_PASTELS[index % ANSWER_PASTELS.length];
  const badge = rating ? RATING_BADGES[rating] : null;

  return (
    <button
      type="button"
      aria-label={`Flashcard ${index + 1}: ${flipped ? 'Answer shown, click to flip to question' : card.question}`}
      aria-pressed={flipped}
      onClick={onToggle}
      className={`w-full text-left ${tall ? 'h-72 sm:h-80' : 'h-60'} cursor-pointer [perspective:1000px] group focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 rounded-2xl`}
    >
      <div
        className={`relative w-full h-full transition-transform duration-500 ease-in-out [transform-style:preserve-3d] ${
          flipped ? '[transform:rotateY(180deg)]' : '[transform:rotateY(0deg)]'
        }`}
      >
        {/* FRONT */}
        <div className="absolute inset-0 w-full h-full bg-white border-2 border-slate-200 p-6 sm:p-7 rounded-2xl [backface-visibility:hidden] flex flex-col justify-between shadow-sm hover:border-purple-300 hover:shadow-md transition-all">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="inline-block text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
                QUESTION
              </span>
              {badge && (
                <span className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${badge.cls}`}>
                  {badge.label}
                </span>
              )}
            </div>
            <p className={`${tall ? 'text-base sm:text-lg' : 'text-[15px]'} font-semibold text-slate-900 leading-snug`}>
              {card.question}
            </p>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              #{String(index + 1).padStart(2, '0')}
            </span>
            <span className="text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 border-2 border-slate-300 rounded-full inline-block" />
              {tall ? 'Tap or press Space to reveal' : 'Tap to reveal'}
            </span>
          </div>
        </div>

        {/* BACK */}
        <div
          className={`absolute inset-0 w-full h-full border-2 ${answerColor} p-6 sm:p-7 rounded-2xl [backface-visibility:hidden] [transform:rotateY(180deg)] flex flex-col justify-between shadow-sm`}
        >
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="inline-block text-[10px] font-bold uppercase tracking-[0.2em] opacity-75 bg-black/5 px-3 py-1 rounded-full">
                ANSWER
              </span>
              {badge && (
                <span className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${badge.cls}`}>
                  {badge.label}
                </span>
              )}
            </div>
            <p
              className={`${tall ? 'text-[15px] sm:text-base max-h-44' : 'text-[14.5px] max-h-32'} font-medium leading-relaxed overflow-y-auto no-scrollbar`}
            >
              {card.answer}
            </p>
          </div>
          <span className="text-[11px] font-medium opacity-60 text-right">
            {tall ? 'Tap or press Space to flip back' : 'Tap to return'}
          </span>
        </div>
      </div>
    </button>
  );
}

export default function FlashcardDeck({
  cards = [],
  searchQuery = '',
  persistedRatings,
  onRateCard,
  onResetRatings,
  initialUnmasteredOnly = false,
}) {
  const [viewMode, setViewMode] = useState('focus'); // 'focus' | 'grid'
  const [unmasteredOnly, setUnmasteredOnly] = useState(initialUnmasteredOnly);
  const [localRatings, setLocalRatings] = useState({});
  const [shuffledKeys, setShuffledKeys] = useState(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [focusFlipped, setFocusFlipped] = useState(false);
  const [gridFlipped, setGridFlipped] = useState({});

  const ratings = persistedRatings ?? localRatings;

  const keyedCards = useMemo(
    () =>
      (Array.isArray(cards) ? cards : []).map((card, idx) => ({
        ...card,
        _key: String(card?.question || '').trim() || `card-${idx}`,
        _origIdx: idx,
      })),
    [cards],
  );

  const orderedCards = useMemo(() => {
    if (!shuffledKeys) return keyedCards;
    const byKey = new Map(keyedCards.map((c) => [c._key, c]));
    const ordered = [];
    for (const key of shuffledKeys) {
      const found = byKey.get(key);
      if (found) {
        ordered.push(found);
        byKey.delete(key);
      }
    }
    for (const leftover of byKey.values()) {
      ordered.push(leftover);
    }
    return ordered;
  }, [keyedCards, shuffledKeys]);

  const visibleCards = useMemo(() => {
    if (!unmasteredOnly) return orderedCards;
    return orderedCards.filter((card) => ratings[card._key] !== 'mastered');
  }, [orderedCards, unmasteredOnly, ratings]);

  const masteredCount = useMemo(
    () => keyedCards.filter((c) => ratings[c._key] === 'mastered').length,
    [keyedCards, ratings],
  );
  const masteryPct = keyedCards.length > 0 ? Math.round((masteredCount / keyedCards.length) * 100) : 0;

  const safeIndex = Math.min(currentIndex, Math.max(0, visibleCards.length - 1));
  const activeCard = visibleCards[safeIndex] || null;

  const goPrev = useCallback(() => {
    if (visibleCards.length <= 1) return;
    setCurrentIndex((prev) => (prev <= 0 ? visibleCards.length - 1 : prev - 1));
    setFocusFlipped(false);
  }, [visibleCards.length]);

  const goNext = useCallback(() => {
    if (visibleCards.length <= 1) return;
    setCurrentIndex((prev) => (prev >= visibleCards.length - 1 ? 0 : prev + 1));
    setFocusFlipped(false);
  }, [visibleCards.length]);

  const rateActiveCard = useCallback(
    (level) => {
      if (!activeCard) return;
      if (onRateCard) {
        onRateCard(activeCard._key, level);
      } else {
        setLocalRatings((prev) => ({ ...prev, [activeCard._key]: level }));
      }
      setFocusFlipped(false);
      if (visibleCards.length > 1) {
        setCurrentIndex((prev) => {
          const nextTotal = unmasteredOnly && level === 'mastered' ? visibleCards.length - 1 : visibleCards.length;
          if (nextTotal <= 0) return 0;
          if (unmasteredOnly && level === 'mastered') {
            return Math.min(prev, nextTotal - 1);
          }
          return prev >= visibleCards.length - 1 ? 0 : prev + 1;
        });
      }
    },
    [activeCard, onRateCard, unmasteredOnly, visibleCards.length],
  );

  // Keyboard shortcuts in Focus Mode
  useEffect(() => {
    if (viewMode !== 'focus' || !activeCard) return undefined;

    const handleKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setFocusFlipped((prev) => !prev);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === '1') {
        e.preventDefault();
        rateActiveCard('again');
      } else if (e.key === '2') {
        e.preventDefault();
        rateActiveCard('good');
      } else if (e.key === '3') {
        e.preventDefault();
        rateActiveCard('mastered');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewMode, activeCard, goNext, goPrev, rateActiveCard]);

  const handleShuffle = () => {
    setShuffledKeys(shuffleArray(keyedCards.map((c) => c._key)));
    setCurrentIndex(0);
    setFocusFlipped(false);
  };

  const handleResetProgress = () => {
    if (onResetRatings) {
      onResetRatings();
    } else {
      setLocalRatings({});
    }
    setUnmasteredOnly(false);
    setShuffledKeys(null);
    setCurrentIndex(0);
    setFocusFlipped(false);
    setGridFlipped({});
  };

  if (keyedCards.length === 0) {
    return (
      <p className="text-xs font-semibold text-slate-400 py-10 text-center">
        {searchQuery
          ? `No flashcards matched "${searchQuery}".`
          : 'No flashcards generated for this document.'}
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {/* Mastery Progress & Deck Controls */}
      <div className="bg-purple-50/50 border border-purple-200/80 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 flex-1 max-w-md">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-purple-950 flex items-center gap-1.5">
                <CheckCircle2 size={14} className="text-emerald-600" />
                Mastery Progress
              </span>
              <span className="font-extrabold text-purple-800 tabular-nums">
                {masteredCount} / {keyedCards.length} Mastered ({masteryPct}%)
              </span>
            </div>
            <div className="w-full h-2 bg-purple-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-purple-500 to-emerald-500 rounded-full transition-all duration-300"
                style={{ width: `${masteryPct}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Focus / Grid Toggle */}
            <div className="inline-flex bg-white border border-slate-200 rounded-xl p-0.5">
              <button
                type="button"
                aria-pressed={viewMode === 'focus'}
                onClick={() => setViewMode('focus')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  viewMode === 'focus'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers size={13} /> Focus
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'grid'}
                onClick={() => setViewMode('grid')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutGrid size={13} /> Grid
              </button>
            </div>

            <button
              type="button"
              onClick={handleShuffle}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:border-purple-300 hover:text-purple-700 px-3 py-1.5 rounded-xl transition-all cursor-pointer"
            >
              <Shuffle size={13} /> Shuffle
            </button>

            <button
              type="button"
              aria-pressed={unmasteredOnly}
              onClick={() => {
                setUnmasteredOnly((prev) => !prev);
                setCurrentIndex(0);
                setFocusFlipped(false);
              }}
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${
                unmasteredOnly
                  ? 'bg-amber-100 border-amber-300 text-amber-900'
                  : 'bg-white border-slate-200 text-slate-700 hover:border-amber-300'
              }`}
            >
              <Filter size={13} /> Review Unmastered
            </button>

            {(Object.keys(ratings).length > 0 || shuffledKeys) && (
              <button
                type="button"
                onClick={handleResetProgress}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-rose-600 bg-white border border-slate-200 hover:border-rose-200 px-3 py-1.5 rounded-xl transition-all cursor-pointer"
              >
                <RotateCcw size={13} /> Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Empty Unmastered State */}
      {visibleCards.length === 0 ? (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-8 text-center space-y-3">
          <CheckCircle2 size={28} className="text-emerald-600 mx-auto" />
          <h3 className="text-base font-extrabold text-emerald-950">All flashcards mastered!</h3>
          <p className="text-xs font-medium text-emerald-800 max-w-sm mx-auto">
            You have marked every card in this deck as mastered. Switch back to all cards or reset progress for another pass.
          </p>
          <div className="flex justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUnmasteredOnly(false)}
              className="text-xs font-bold bg-white border border-emerald-300 text-emerald-800 px-4 py-2 rounded-xl hover:bg-emerald-100 transition-colors cursor-pointer"
            >
              Show All Cards
            </button>
            <button
              type="button"
              onClick={handleResetProgress}
              className="text-xs font-bold bg-emerald-600 text-white px-4 py-2 rounded-xl hover:bg-emerald-700 transition-colors cursor-pointer"
            >
              Reset Deck Progress
            </button>
          </div>
        </div>
      ) : viewMode === 'focus' && activeCard ? (
        /* FOCUS MODE */
        <div className="max-w-2xl mx-auto space-y-5">
          <FlipCard
            card={activeCard}
            index={activeCard._origIdx}
            flipped={focusFlipped}
            onToggle={() => setFocusFlipped((prev) => !prev)}
            rating={ratings[activeCard._key]}
            tall
          />

          {/* Navigation + Confidence Ratings */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous flashcard"
                onClick={goPrev}
                disabled={visibleCards.length <= 1}
                className="p-2.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:border-purple-300 hover:text-purple-700 disabled:opacity-40 transition-all cursor-pointer"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="text-xs font-extrabold text-slate-600 px-3 tabular-nums">
                {safeIndex + 1} / {visibleCards.length}
              </span>
              <button
                type="button"
                aria-label="Next flashcard"
                onClick={goNext}
                disabled={visibleCards.length <= 1}
                className="p-2.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:border-purple-300 hover:text-purple-700 disabled:opacity-40 transition-all cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => rateActiveCard('again')}
                className={`text-xs font-bold px-3.5 py-2 rounded-xl border transition-all cursor-pointer ${
                  ratings[activeCard._key] === 'again'
                    ? 'bg-rose-600 border-rose-600 text-white shadow-sm'
                    : 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                }`}
              >
                1 · Again
              </button>
              <button
                type="button"
                onClick={() => rateActiveCard('good')}
                className={`text-xs font-bold px-3.5 py-2 rounded-xl border transition-all cursor-pointer ${
                  ratings[activeCard._key] === 'good'
                    ? 'bg-amber-500 border-amber-500 text-white shadow-sm'
                    : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                }`}
              >
                2 · Good
              </button>
              <button
                type="button"
                onClick={() => rateActiveCard('mastered')}
                className={`text-xs font-bold px-3.5 py-2 rounded-xl border transition-all cursor-pointer ${
                  ratings[activeCard._key] === 'mastered'
                    ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                3 · Mastered
              </button>
            </div>
          </div>

          <p className="text-[11px] font-medium text-slate-400 text-center">
            Shortcuts: <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600 font-semibold">Space</kbd> flip
            {' · '}
            <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600 font-semibold">←</kbd>{' '}
            <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600 font-semibold">→</kbd> navigate
            {' · '}
            <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600 font-semibold">1</kbd>
            <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600 font-semibold ml-0.5">2</kbd>
            <kbd className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 rounded text-slate-600 font-semibold ml-0.5">3</kbd> rate
          </p>
        </div>
      ) : (
        /* GRID MODE */
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {visibleCards.map((cardItem) => (
            <FlipCard
              key={cardItem._key}
              card={cardItem}
              index={cardItem._origIdx}
              flipped={Boolean(gridFlipped[cardItem._key])}
              onToggle={() =>
                setGridFlipped((prev) => ({
                  ...prev,
                  [cardItem._key]: !prev[cardItem._key],
                }))
              }
              rating={ratings[cardItem._key]}
            />
          ))}
        </div>
      )}
    </div>
  );
}
