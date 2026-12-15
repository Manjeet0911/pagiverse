import { useMemo, useState } from 'react';
import {
  BookMarked,
  Eye,
  EyeOff,
  Copy,
  Check,
  Sparkles,
} from 'lucide-react';

const CATEGORY_META = {
  all:     { label: 'All',      badge: 'bg-slate-100 border-slate-200 text-slate-700',   active: 'bg-slate-900 border-slate-900 text-white' },
  concept: { label: 'Concepts', badge: 'bg-sky-100 border-sky-200 text-sky-800',         active: 'bg-sky-600 border-sky-600 text-white' },
  formula: { label: 'Formulas', badge: 'bg-violet-100 border-violet-200 text-violet-800', active: 'bg-violet-600 border-violet-600 text-white' },
  law:     { label: 'Laws',     badge: 'bg-amber-100 border-amber-200 text-amber-800',   active: 'bg-amber-600 border-amber-600 text-white' },
  person:  { label: 'People',   badge: 'bg-emerald-100 border-emerald-200 text-emerald-800', active: 'bg-emerald-600 border-emerald-600 text-white' },
};

const CATEGORY_BORDER_ACCENT = {
  concept: 'border-l-sky-500',
  formula: 'border-l-violet-500',
  law:     'border-l-amber-500',
  person:  'border-l-emerald-500',
};

const CATEGORIES = ['all', 'concept', 'formula', 'law', 'person'];

export default function GlossaryPanel({
  items = [],
  searchQuery = '',
  onCopyText,
  copiedTarget = '',
}) {
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [hideDefinitions, setHideDefinitions] = useState(false);
  const [revealedMap, setRevealedMap] = useState({});

  const counts = useMemo(() => {
    const tally = { all: items.length, concept: 0, formula: 0, law: 0, person: 0 };
    for (const item of items) {
      const cat = CATEGORY_META[item?.category] ? item.category : 'concept';
      tally[cat] += 1;
    }
    return tally;
  }, [items]);

  const effectiveCategory =
    selectedCategory !== 'all' && counts[selectedCategory] === 0 ? 'all' : selectedCategory;

  const visibleItems = useMemo(() => {
    if (effectiveCategory === 'all') return items;
    return items.filter((item) => {
      const cat = CATEGORY_META[item?.category] ? item.category : 'concept';
      return cat === effectiveCategory;
    });
  }, [items, effectiveCategory]);

  const toggleHideDefinitions = () => {
    setHideDefinitions((prev) => {
      const next = !prev;
      if (next) {
        setRevealedMap({});
      }
      return next;
    });
  };

  const toggleRevealTerm = (termKey) => {
    setRevealedMap((prev) => ({
      ...prev,
      [termKey]: !prev[termKey],
    }));
  };

  if (items.length === 0) {
    return (
      <div className="py-12 px-6 text-center bg-slate-50/70 border border-slate-200 border-dashed rounded-2xl space-y-2.5">
        <div className="w-11 h-11 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center mx-auto">
          <BookMarked size={20} />
        </div>
        <p className="text-sm font-bold text-slate-700">
          {searchQuery
            ? `No glossary terms matched "${searchQuery}".`
            : 'No glossary terms or formulas extracted for this document.'}
        </p>
        <p className="text-xs font-medium text-slate-500 max-w-md mx-auto">
          {searchQuery
            ? 'Clear the search filter to browse all terms and formulas.'
            : 'Re-analyze this PDF to extract structured concepts, formulas, laws, and key figures.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* CONTROLS BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter glossary by category">
          {CATEGORIES.map((cat) => {
            const count = counts[cat];
            const isSelected = effectiveCategory === cat;
            const meta = CATEGORY_META[cat];
            return (
              <button
                key={cat}
                type="button"
                disabled={cat !== 'all' && count === 0}
                aria-pressed={isSelected}
                onClick={() => setSelectedCategory(cat)}
                className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-xl border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isSelected
                    ? meta.active
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span>{meta.label}</span>
                <span
                  className={`text-[10px] tabular-nums px-1.5 py-0.2 rounded-md ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-pressed={hideDefinitions}
          onClick={toggleHideDefinitions}
          className={`inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-1.5 rounded-xl border transition-all cursor-pointer ${
            hideDefinitions
              ? 'bg-violet-600 border-violet-600 text-white shadow-sm'
              : 'bg-white border-slate-200 text-slate-700 hover:border-violet-300 hover:text-violet-700'
          }`}
        >
          {hideDefinitions ? <Eye size={13} /> : <EyeOff size={13} />}
          <span>{hideDefinitions ? 'Show Definitions' : 'Hide Definitions'}</span>
        </button>
      </div>

      {hideDefinitions && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-violet-50/80 border border-violet-200 rounded-xl px-4 py-2 text-xs font-medium text-violet-900">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles size={13} className="text-violet-600 shrink-0" />
            Self-test mode active — recall each definition mentally, then click a card to check your answer.
          </span>
          {Object.values(revealedMap).some(Boolean) && (
            <button
              type="button"
              onClick={() => setRevealedMap({})}
              className="text-[11px] font-bold text-violet-700 hover:text-violet-950 underline cursor-pointer"
            >
              Re-hide All
            </button>
          )}
        </div>
      )}

      {/* GLOSSARY CARDS GRID */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {visibleItems.map((item, idx) => {
          const category = CATEGORY_META[item?.category] ? item.category : 'concept';
          const badgeCls = CATEGORY_META[category].badge;
          const accentCls = CATEGORY_BORDER_ACCENT[category] || 'border-l-sky-500';
          const termKey = `${item.term}-${idx}`;
          const copyKey = `glossary:${termKey}`;
          const isCopied = copiedTarget === copyKey;
          const isRevealed = !hideDefinitions || Boolean(revealedMap[termKey]);

          return (
            <article
              key={termKey}
              className={`bg-white border border-slate-200 border-l-4 ${accentCls} rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-[10px] font-extrabold uppercase tracking-[0.12em] px-2 py-0.5 rounded-md border ${badgeCls}`}>
                      {category}
                    </span>
                    {item.page_ref && (
                      <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                        {item.page_ref}
                      </span>
                    )}
                  </div>
                  <h3 className="text-[15px] font-extrabold text-slate-900 leading-snug">
                    {item.term}
                  </h3>
                </div>

                <button
                  type="button"
                  aria-label={`Copy ${item.term} definition`}
                  onClick={() => onCopyText?.(`**${item.term}**: ${item.definition}`, copyKey)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-emerald-700 px-2 py-1 rounded-lg hover:bg-emerald-50 transition-colors cursor-pointer shrink-0"
                >
                  {isCopied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                  <span>{isCopied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              {isRevealed ? (
                <div className="space-y-2">
                  <p
                    className={`text-[13.5px] font-medium text-slate-700 leading-relaxed ${
                      category === 'formula'
                        ? 'bg-violet-50/70 border border-violet-100 rounded-xl px-3 py-2 font-mono text-[12.5px] text-violet-950'
                        : ''
                    }`}
                  >
                    {item.definition}
                  </p>
                  {hideDefinitions && (
                    <button
                      type="button"
                      onClick={() => toggleRevealTerm(termKey)}
                      className="text-[11px] font-semibold text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      Hide again
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  aria-expanded="false"
                  onClick={() => toggleRevealTerm(termKey)}
                  className="w-full py-3.5 px-4 rounded-xl bg-slate-50 hover:bg-violet-50/70 border border-dashed border-slate-300 hover:border-violet-300 text-xs font-bold text-slate-500 hover:text-violet-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Eye size={13} />
                  <span>Tap to reveal definition</span>
                </button>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
