import { useState, useRef } from 'react';
import {
  Upload,
  FileText,
  X,
  ArrowRight,
  Clock,
  Layers,
  AlertCircle,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { SAMPLE_STUDY_KITS } from '../data/sampleStudyKits.js';

export default function PdfUploadCard({
  file,
  preflight,
  inspecting = false,
  loading = false,
  inlineError = '',
  onSelectFile,
  onClearFile,
  onSubmitUpload,
  onLoadSample,
  variant = 'compact', // 'compact' | 'hero'
}) {
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef(null);
  const isHero = variant === 'hero';

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      onSelectFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      onSelectFile(e.target.files[0]);
    }
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const handleClear = (e) => {
    e.stopPropagation();
    if (inputRef.current) inputRef.current.value = '';
    onClearFile();
  };

  return (
    <div
      className={
        isHero
          ? 'bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 shadow-sm space-y-4'
          : 'bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3'
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2
            className={
              isHero
                ? 'text-sm font-extrabold text-slate-900 tracking-tight flex items-center gap-2'
                : 'text-[11px] font-extrabold text-slate-500 uppercase tracking-[0.15em] flex items-center gap-2'
            }
          >
            <Upload size={isHero ? 15 : 13} className="text-emerald-500 shrink-0" />
            <span>{isHero ? 'Upload a PDF to Build Your Study Kit' : 'Feed Core Document PDF'}</span>
          </h2>
          {isHero && (
            <p className="text-xs font-medium text-slate-500 mt-1">
              Drop a chapter, lecture deck, or scanned notes—Pagiverse checks your PDF instantly and streams summaries, flashcards, and practice quizzes.
            </p>
          )}
        </div>

        {file && !loading && (
          <button
            type="button"
            aria-label="Clear selected PDF"
            onClick={handleClear}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* Dropzone */}
      <button
        type="button"
        aria-label={isHero ? 'Drop or choose a PDF document to analyze' : 'Choose PDF document to upload'}
        onDragEnter={handleDrag}
        onDragOver={handleDrag}
        onDragLeave={handleDrag}
        onDrop={handleDrop}
        onClick={() => !loading && inputRef.current?.click()}
        disabled={loading}
        className={`w-full border-2 border-dashed rounded-xl text-center transition-all flex flex-col items-center justify-center ${
          isHero ? 'p-6 sm:p-8 min-h-[164px]' : 'p-5 min-h-[144px]'
        } ${
          loading
            ? 'border-slate-200 bg-slate-50/70 opacity-70 cursor-not-allowed'
            : dragActive
              ? 'border-emerald-500 bg-emerald-50/90 scale-[1.005] shadow-inner cursor-copy'
              : inlineError
                ? 'border-rose-300 bg-rose-50/40 hover:border-rose-400 cursor-pointer'
                : file && preflight?.valid
                  ? 'border-emerald-300 bg-emerald-50/35 hover:border-emerald-400 cursor-pointer'
                  : 'border-slate-200 bg-slate-50/60 hover:border-emerald-400 hover:bg-emerald-50/30 cursor-pointer'
        }`}
      >
        {inspecting ? (
          <div className="space-y-2.5">
            <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs font-semibold text-slate-600">Inspecting PDF signature & pages...</p>
          </div>
        ) : file && preflight?.valid ? (
          <div className={`w-full ${isHero ? 'max-w-lg mx-auto' : ''} space-y-3`}>
            <div className="flex items-center justify-center gap-2.5">
              <div className="w-10 h-10 bg-emerald-100 border border-emerald-200 rounded-xl flex items-center justify-center shrink-0">
                <FileText size={19} className="text-emerald-700" />
              </div>
              <div className="text-left min-w-0">
                <p className="text-xs sm:text-[13px] font-bold text-slate-900 truncate max-w-[210px] sm:max-w-xs">
                  {file.name}
                </p>
                <p className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1 mt-0.5">
                  <CheckCircle2 size={12} /> Verified PDF ready
                </p>
              </div>
            </div>

            {/* Instant Pre-Flight Metadata Pills */}
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-700 bg-white border border-slate-200 px-2.5 py-1 rounded-lg">
                {preflight.sizeLabel}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-100/80 border border-emerald-200 px-2.5 py-1 rounded-lg">
                <Layers size={11} /> ~{preflight.pageCount} {preflight.pageCount === 1 ? 'page' : 'pages'}
              </span>
              {preflight.estimatedTime && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-800 bg-sky-100/80 border border-sky-200 px-2.5 py-1 rounded-lg">
                  <Clock size={11} /> {preflight.estimatedTime}
                </span>
              )}
            </div>

            {preflight.exceedsMultimodalLimit && (
              <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                Over 20 MB: text-layer extraction works normally; scanned vision fallback requires &le; 20 MB.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center mx-auto transition-transform ${
                dragActive
                  ? 'bg-emerald-500 text-white scale-110 shadow-md'
                  : 'bg-slate-100 text-slate-400'
              }`}
            >
              <Upload size={isHero ? 20 : 18} />
            </div>
            <div className="space-y-1">
              <p className={`${isHero ? 'text-xs sm:text-sm' : 'text-[11px]'} font-bold text-slate-700 leading-snug`}>
                {dragActive
                  ? 'Release to inspect PDF'
                  : isHero
                    ? 'Drag & drop a PDF anywhere, or click to browse'
                    : 'Drag & drop or click to choose PDF'}
              </p>
              <p className="text-[11px] font-medium text-slate-400">
                Supports text & scanned PDFs up to 50 MB
              </p>
            </div>
          </div>
        )}
      </button>

      <input
        ref={inputRef}
        type="file"
        aria-label={isHero ? 'Hero PDF file input' : 'Sidebar PDF file input'}
        className="hidden"
        accept=".pdf,application/pdf"
        onChange={handleFileChange}
      />

      {/* Inline Validation Error */}
      {inlineError && (
        <div
          role="alert"
          className="flex items-start gap-2 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-3 py-2.5 text-[11px] font-semibold"
        >
          <AlertCircle size={14} className="text-rose-500 shrink-0 mt-0.5" />
          <span>{inlineError}</span>
        </div>
      )}

      {/* Primary Action CTA when verified file is staged */}
      {file && preflight?.valid && !loading && (
        <button
          type="button"
          onClick={onSubmitUpload}
          className="w-full bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-bold py-2.5 px-4 rounded-xl shadow hover:shadow-emerald-400/30 flex items-center justify-center gap-2 text-xs transition-all hover:from-emerald-600 hover:to-teal-600 active:scale-[0.98] cursor-pointer"
        >
          Initialize Deep AI Processing <ArrowRight size={13} />
        </button>
      )}

      {/* Quick-Load Sample Pills (Compact Sidebar Mode when idle) */}
      {!isHero && !file && !loading && onLoadSample && (
        <div className="pt-1 border-t border-slate-100 space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 flex items-center gap-1">
            <Sparkles size={11} className="text-emerald-500" /> Quick-Load Sample
          </p>
          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_STUDY_KITS.map((kit) => (
              <button
                key={kit.id}
                type="button"
                onClick={() => onLoadSample(kit)}
                className="text-[11px] font-semibold text-slate-600 hover:text-emerald-800 bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
              >
                {kit.shortLabel}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
