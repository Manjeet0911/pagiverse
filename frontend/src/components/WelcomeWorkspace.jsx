import { useState } from 'react';
import {
  Sparkles,
  ArrowRight,
  BookOpen,
  HelpCircle,
  ClipboardCheck,
  Network,
  CheckCircle2,
  XCircle,
  RotateCcw,
} from 'lucide-react';
import { SAMPLE_STUDY_KITS } from '../data/sampleStudyKits.js';
import PdfUploadCard from './PdfUploadCard.jsx';

const KIT_ACCENTS = {
  emerald: {
    pill: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    hover: 'hover:border-emerald-300 hover:bg-emerald-50/35',
    cta: 'text-emerald-700',
  },
  amber: {
    pill: 'bg-amber-100 text-amber-800 border-amber-200',
    hover: 'hover:border-amber-300 hover:bg-amber-50/35',
    cta: 'text-amber-700',
  },
  sky: {
    pill: 'bg-sky-100 text-sky-800 border-sky-200',
    hover: 'hover:border-sky-300 hover:bg-sky-50/35',
    cta: 'text-sky-700',
  },
};

const MINI_MAP_NODES = [
  {
    id: 'merge',
    label: 'Merge Sort',
    detail: 'Guaranteed O(n log n) worst-case runtime & stable tie ordering via linear O(n) merge.',
  },
  {
    id: 'quick',
    label: 'Quicksort',
    detail: 'In-place pivot partitioning with O(n log n) expected speed and strong CPU cache locality.',
  },
  {
    id: 'master',
    label: 'Master Theorem',
    detail: 'Solves T(n) = aT(n/b) + f(n) across 3 balanced vs. leaf/root-heavy cases.',
  },
];

const MINI_QUIZ_OPTIONS = [
  { label: 'Quicksort', correct: false },
  { label: 'Merge Sort', correct: true },
  { label: 'Heap Sort', correct: false },
];

export default function WelcomeWorkspace({
  file,
  preflight,
  inspecting,
  loading,
  inlineError,
  onSelectFile,
  onClearFile,
  onSubmitUpload,
  onLoadSample,
}) {
  const [miniFlipped, setMiniFlipped] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState('merge');
  const [teaserChoice, setTeaserChoice] = useState(null);

  const activeMiniNode =
    MINI_MAP_NODES.find((n) => n.id === selectedNodeId) || MINI_MAP_NODES[0];

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* 1. ELEVATED HERO PDF UPLOAD DROPZONE */}
      <PdfUploadCard
        variant="hero"
        file={file}
        preflight={preflight}
        inspecting={inspecting}
        loading={loading}
        inlineError={inlineError}
        onSelectFile={onSelectFile}
        onClearFile={onClearFile}
        onSubmitUpload={onSubmitUpload}
      />

      {/* 2. 1-CLICK SAMPLE STUDY KITS */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
              <Sparkles size={15} className="text-emerald-500" />
              Try a Sample Study Kit in 1 Click
            </h2>
            <p className="text-xs font-medium text-slate-500 mt-0.5">
              Explore summaries, flashcards, practice quizzes, and readiness tracking right away—no PDF required.
            </p>
          </div>
          <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg self-start sm:self-center">
            Instant Demo
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {SAMPLE_STUDY_KITS.map((kit) => {
            const theme = KIT_ACCENTS[kit.accent] || KIT_ACCENTS.emerald;
            return (
              <button
                key={kit.id}
                type="button"
                onClick={() => onLoadSample(kit)}
                className={`text-left bg-slate-50/60 border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 transition-all cursor-pointer group ${theme.hover} hover:shadow-sm`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-extrabold uppercase tracking-[0.14em] px-2.5 py-0.5 rounded-full border ${theme.pill}`}
                    >
                      {kit.domainTag}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-400">
                      {kit.pageCount} pages
                    </span>
                  </div>
                  <h3 className="text-sm font-extrabold text-slate-900 leading-snug">
                    {kit.title}
                  </h3>
                  <p className="text-xs font-medium text-slate-500 leading-relaxed">
                    {kit.subtitle}
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <HelpCircle size={12} className="text-purple-500" />
                      {kit.analytics.flashcards.length} Cards
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1">
                      <ClipboardCheck size={12} className="text-teal-500" />
                      {kit.analytics.practice_questions.length} MCQs
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1">
                      <BookOpen size={12} className="text-sky-500" />
                      {kit.analytics.glossary.length} Terms
                    </span>
                  </div>
                  <div className={`text-xs font-bold flex items-center gap-1.5 ${theme.cta}`}>
                    Open Study Kit
                    <ArrowRight size={13} className="transition-transform group-hover:translate-x-1" />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. INTERACTIVE MICRO-PREVIEW STRIP */}
      <section className="space-y-3">
        <h2 className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-slate-400 px-1">
          Interactive Study Preview — Try These Right Here
        </h2>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Micro-Preview 1: Clickable Mini Flashcard */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-purple-700 bg-purple-50 border border-purple-200 px-2.5 py-0.5 rounded-full">
                Active Recall
              </span>
              <span className="text-[11px] font-medium text-slate-400">Click card to flip</span>
            </div>

            <button
              type="button"
              aria-pressed={miniFlipped}
              aria-label="Preview flashcard: click to flip between question and answer"
              onClick={() => setMiniFlipped((prev) => !prev)}
              className="w-full text-left h-36 cursor-pointer [perspective:900px] focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 rounded-xl"
            >
              <div
                className={`relative w-full h-full transition-transform duration-500 [transform-style:preserve-3d] ${
                  miniFlipped ? '[transform:rotateY(180deg)]' : ''
                }`}
              >
                <div className="absolute inset-0 bg-slate-50 border border-slate-200 hover:border-purple-300 rounded-xl p-4 [backface-visibility:hidden] flex flex-col justify-between">
                  <p className="text-xs font-bold text-slate-800 leading-snug">
                    Why do comparison sorts have an Ω(n log n) lower bound?
                  </p>
                  <span className="text-[11px] font-semibold text-purple-600">Tap to reveal answer →</span>
                </div>
                <div className="absolute inset-0 bg-purple-50 border border-purple-200 rounded-xl p-4 [backface-visibility:hidden] [transform:rotateY(180deg)] flex flex-col justify-between">
                  <p className="text-xs font-medium text-purple-950 leading-relaxed">
                    A binary decision tree distinguishing n! permutations must have height at least log₂(n!) = Ω(n log n).
                  </p>
                  <span className="text-[11px] font-semibold text-purple-700 text-right">Tap to flip back</span>
                </div>
              </div>
            </button>
          </div>

          {/* Micro-Preview 2: 3-Node Interactive Mind Map Preview */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full inline-flex items-center gap-1">
                <Network size={11} /> Concept Map
              </span>
              <span className="text-[11px] font-medium text-slate-400">Click any node</span>
            </div>

            <div className="space-y-3">
              <div className="flex flex-col items-center gap-2">
                <span className="text-[11px] font-extrabold text-emerald-950 bg-emerald-100 border border-emerald-300 px-3 py-1 rounded-lg">
                  Divide & Conquer
                </span>
                <div className="w-px h-2.5 bg-slate-300" />
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {MINI_MAP_NODES.map((node) => {
                    const active = node.id === selectedNodeId;
                    return (
                      <button
                        key={node.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedNodeId(node.id)}
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-all cursor-pointer ${
                          active
                            ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-300'
                        }`}
                      >
                        {node.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <p className="text-[11.5px] font-medium text-slate-600 bg-slate-50 border border-slate-100 rounded-xl p-2.5 leading-relaxed">
                {activeMiniNode.detail}
              </p>
            </div>
          </div>

          {/* Micro-Preview 3: 1-Question Interactive Quiz Teaser */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-teal-700 bg-teal-50 border border-teal-200 px-2.5 py-0.5 rounded-full">
                Instant Quiz
              </span>
              {teaserChoice !== null && (
                <button
                  type="button"
                  onClick={() => setTeaserChoice(null)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-teal-700 cursor-pointer"
                >
                  <RotateCcw size={11} /> Reset
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              <p className="text-xs font-bold text-slate-800 leading-snug">
                Which sort guarantees O(n log n) worst case &amp; stability?
              </p>

              <div className="grid grid-cols-3 gap-1.5">
                {MINI_QUIZ_OPTIONS.map((opt, idx) => {
                  const chosen = teaserChoice === idx;
                  const answered = teaserChoice !== null;
                  let cls =
                    'bg-slate-50 border-slate-200 text-slate-700 hover:border-teal-400 hover:bg-teal-50/40';
                  if (answered) {
                    if (opt.correct) cls = 'bg-emerald-50 border-emerald-400 text-emerald-900';
                    else if (chosen) cls = 'bg-rose-50 border-rose-400 text-rose-900';
                    else cls = 'bg-slate-50/50 border-slate-200 text-slate-400';
                  }

                  return (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={answered}
                      onClick={() => setTeaserChoice(idx)}
                      className={`text-[11px] font-bold px-2 py-2 rounded-lg border transition-all flex items-center justify-center gap-1 ${
                        answered ? 'cursor-default' : 'cursor-pointer'
                      } ${cls}`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {answered && opt.correct && <CheckCircle2 size={12} className="text-emerald-600 shrink-0" />}
                      {answered && chosen && !opt.correct && <XCircle size={12} className="text-rose-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>

              {teaserChoice !== null && (
                <p className="text-[11px] font-medium text-slate-600 bg-teal-50/60 border border-teal-100 rounded-lg px-2.5 py-2 leading-snug">
                  {MINI_QUIZ_OPTIONS[teaserChoice].correct
                    ? 'Correct! Merge Sort splits evenly and preserves equal-key order.'
                    : 'Not quite — Merge Sort is the one that guarantees both O(n log n) worst case and stability.'}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
