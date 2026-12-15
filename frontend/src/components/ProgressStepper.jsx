import { Check, FileSearch, Layers, Sparkles, PackageCheck, Eye, X } from 'lucide-react';

const STEPS = [
  { id: 'extract', label: 'Extract', sub: 'PDF pages & text', icon: FileSearch },
  { id: 'chunk', label: 'Filter & Pack', sub: 'Token budget', icon: Layers },
  { id: 'analyze', label: 'AI Analysis', sub: 'Gemini study kit', icon: Sparkles },
  { id: 'compile', label: 'Compile Kit', sub: 'Quiz & flashcards', icon: PackageCheck },
];

const STEP_RANK = {
  extract: 0,
  chunk: 1,
  analyze: 2,
  compile: 3,
  completed: 4,
  failed: -1,
};

export default function ProgressStepper({ progressState, filename, onCancel }) {
  const {
    step = 'extract',
    stage = 'Initializing document pipeline...',
    progress = 10,
    totalPages = null,
    processedChunks = 0,
    totalChunks = 0,
    mode = null,
  } = progressState || {};

  const activeRank = STEP_RANK[step] ?? 0;
  const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6 self-start"
    >
      {/* Header + Percentage */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            <h3 className="text-base font-extrabold text-slate-900 tracking-tight">
              Analyzing Document Architecture
            </h3>
          </div>
          {filename && (
            <p className="text-xs font-medium text-slate-400 truncate mt-1">
              {filename}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {totalPages ? (
            <span className="text-[11px] font-bold text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-lg">
              {totalPages} {totalPages === 1 ? 'page' : 'pages'}
            </span>
          ) : null}

          {mode === 'multimodal' ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg">
              <Eye size={12} /> Visual PDF Mode
            </span>
          ) : totalChunks > 0 ? (
            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
              Chunk {Math.min(processedChunks + (step === 'analyze' && processedChunks < totalChunks ? 1 : 0), totalChunks)} / {totalChunks}
            </span>
          ) : null}

          <span className="text-xs font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg tabular-nums">
            {clampedProgress}%
          </span>

          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-rose-700 bg-white border border-slate-200 hover:border-rose-200 hover:bg-rose-50 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
            >
              <X size={12} /> Cancel Analysis
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
        <div
          className="bg-gradient-to-r from-emerald-500 to-teal-500 h-full transition-all duration-500 ease-out rounded-full"
          style={{ width: `${clampedProgress}%` }}
        />
      </div>

      {/* 4-Step Pipeline Track */}
      <ol className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {STEPS.map((item, idx) => {
          const Icon = item.icon;
          const isCompleted = activeRank > idx || (mode === 'multimodal' && item.id === 'chunk' && activeRank >= 2);
          const isCurrent = activeRank === idx;

          return (
            <li
              key={item.id}
              className={`rounded-xl border p-3.5 transition-all ${
                isCompleted
                  ? 'bg-emerald-50/70 border-emerald-200'
                  : isCurrent
                    ? 'bg-white border-emerald-400 shadow-sm ring-2 ring-emerald-100'
                    : 'bg-slate-50/60 border-slate-100'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                    isCompleted
                      ? 'bg-emerald-500 text-white'
                      : isCurrent
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-200/70 text-slate-400'
                  }`}
                >
                  {isCompleted ? <Check size={14} strokeWidth={3} /> : <Icon size={14} />}
                </div>
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider ${
                    isCompleted
                      ? 'text-emerald-700'
                      : isCurrent
                        ? 'text-emerald-600'
                        : 'text-slate-400'
                  }`}
                >
                  0{idx + 1}
                </span>
              </div>
              <p
                className={`text-xs font-bold leading-tight ${
                  isCompleted || isCurrent ? 'text-slate-900' : 'text-slate-400'
                }`}
              >
                {item.label}
              </p>
              <p className="text-[11px] font-medium text-slate-400 mt-0.5 truncate">
                {mode === 'multimodal' && item.id === 'chunk' ? 'Direct vision' : item.sub}
              </p>
            </li>
          );
        })}
      </ol>

      {/* Live Stage Caption */}
      <div className="flex items-center gap-3 bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-3">
        <div className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin shrink-0" />
        <p className="text-xs font-semibold text-slate-700 leading-snug">{stage}</p>
      </div>
    </div>
  );
}
