import { FileText, History, Trash2, Sparkles } from 'lucide-react';
import { computeStudyReadiness } from '../utils/studyProgress.js';

export default function ArchiveSidebar({
  historyList = [],
  activeDocId = '',
  isSampleKit = false,
  allProgress = {},
  confirmClearHistory = false,
  onLoadItem,
  onDeleteItem,
  onClearAll,
  onCancelClear,
  onOpenFirstSample,
}) {
  return (
    <section
      aria-label="Analysis archive repository"
      className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm"
    >
      <div className="flex justify-between items-center mb-3 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-[10.5px] font-extrabold text-slate-500 uppercase tracking-[0.14em] flex items-center gap-1.5 truncate">
            <History size={12} className="text-emerald-600 shrink-0" />
            <span>Study Archive</span>
          </h2>
          {historyList.length > 0 && (
            <span className="text-[10px] font-bold text-slate-500 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded-md tabular-nums shrink-0">
              {historyList.length}
            </span>
          )}
        </div>

        {historyList.length > 0 && (
          <div className="flex items-center gap-1 shrink-0">
            {confirmClearHistory && (
              <button
                type="button"
                onClick={onCancelClear}
                className="text-[10.5px] text-slate-500 hover:text-slate-700 font-semibold px-2 py-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={onClearAll}
              className={`text-[10.5px] font-bold flex items-center gap-1 px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                confirmClearHistory
                  ? 'bg-rose-600 text-white hover:bg-rose-700'
                  : 'text-rose-500 hover:text-rose-700 hover:bg-rose-50'
              }`}
            >
              <Trash2 size={11} />
              <span>{confirmClearHistory ? 'Confirm Clear' : 'Clear All'}</span>
            </button>
          </div>
        )}
      </div>

      <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5 no-scrollbar">
        {historyList.length === 0 ? (
          <div className="rounded-xl bg-slate-50/80 border border-dashed border-slate-200 p-4 text-center space-y-2">
            <p className="text-[11.5px] font-bold text-slate-600">No saved PDFs yet</p>
            <p className="text-[11px] font-medium text-slate-400 leading-relaxed">
              Analyzed PDFs are automatically stored here so you can reopen notes, mind maps, and quiz progress anytime.
            </p>
            {onOpenFirstSample && (
              <button
                type="button"
                onClick={onOpenFirstSample}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
              >
                <Sparkles size={11} /> Try a Sample Kit
              </button>
            )}
          </div>
        ) : (
          historyList.map((item) => {
            const isActive = !isSampleKit && Boolean(activeDocId) && item.id === activeDocId;
            const itemProgress = allProgress[item.id];
            const itemReadiness = itemProgress
              ? computeStudyReadiness(item.analytics, itemProgress)
              : null;

            return (
              <div
                key={item.id}
                className={`group p-2.5 rounded-xl border transition-all space-y-1.5 ${
                  isActive
                    ? 'bg-emerald-50/80 border-emerald-300 shadow-sm'
                    : 'bg-slate-50/70 border-slate-100 hover:border-emerald-200 hover:bg-emerald-50/40'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => onLoadItem(item)}
                    aria-current={isActive ? 'true' : undefined}
                    className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <FileText
                      size={13}
                      className={isActive ? 'text-emerald-600 shrink-0' : 'text-slate-400 shrink-0'}
                    />
                    <span
                      className={`text-[11.5px] truncate ${
                        isActive ? 'font-bold text-emerald-950' : 'font-semibold text-slate-700'
                      }`}
                    >
                      {item.filename}
                    </span>
                  </button>

                  {isActive && (
                    <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-emerald-700 bg-emerald-100 border border-emerald-200 px-1.5 py-0.5 rounded-md shrink-0">
                      Open
                    </span>
                  )}

                  <button
                    type="button"
                    aria-label={`Delete ${item.filename}`}
                    title={`Delete ${item.filename}`}
                    onClick={(e) => onDeleteItem(item.id, e)}
                    className="p-1 text-slate-400 hover:text-rose-600 bg-white rounded-lg opacity-75 group-hover:opacity-100 hover:bg-rose-50 hover:border-rose-200 transition-all border border-slate-200 cursor-pointer shrink-0"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>

                {itemReadiness && itemReadiness.readinessPct > 0 && (
                  <div className="flex items-center gap-2 px-0.5">
                    <div className="flex-1 h-1.5 bg-slate-200/80 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all"
                        style={{ width: `${itemReadiness.readinessPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-bold text-emerald-700 tabular-nums">
                      {itemReadiness.readinessPct}%
                    </span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
