import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  FileText, Upload, Sparkles, Calendar, BookOpen,
  Layers, HelpCircle, ChevronRight,
  X, PanelLeftClose, PanelLeftOpen,
  Download, ChevronDown, ChevronUp, AlertCircle,
  Search, Copy, Check, FileSpreadsheet, ClipboardCheck,
  CheckCircle2, Target, Network, BookMarked, FileDown, Filter
} from 'lucide-react';
import {
  HISTORY_STORAGE_KEY,
  detectDomainHeaders,
  downloadAnalyticsReport,
  exportFlashcardsAnkiCsv,
  exportFullStudyKitMarkdown,
  filterAnalyticsByQuery,
  formatSectionAsMarkdown,
  saveHistoryWithQuotaProtection,
} from './utils/analytics.js';
import { countMindMapNodes } from './utils/mindMapLayout.js';
import { inspectPdfFile } from './utils/pdfPreflight.js';
import { computeStudyReadiness } from './utils/studyProgress.js';
import { SAMPLE_STUDY_KITS } from './data/sampleStudyKits.js';
import { useDocumentPipeline } from './hooks/useDocumentPipeline.js';
import { useStudyProgress } from './hooks/useStudyProgress.js';
import ProgressStepper from './components/ProgressStepper.jsx';
import FlashcardDeck from './components/FlashcardDeck.jsx';
import PracticeQuiz from './components/PracticeQuiz.jsx';
import PdfUploadCard from './components/PdfUploadCard.jsx';
import WelcomeWorkspace from './components/WelcomeWorkspace.jsx';
import MindMapViewer from './components/MindMapViewer.jsx';
import GlossaryPanel from './components/GlossaryPanel.jsx';
import ArchiveSidebar from './components/ArchiveSidebar.jsx';

// ── TAB COLOR PALETTES ──────────────────────────────────────────────────────
const TAB_PALETTE = {
  summary:     { bg: 'bg-emerald-50/70', border: 'border-emerald-200', accent: 'border-l-emerald-500', badge: 'bg-emerald-100 border-emerald-300 text-emerald-800', label: 'text-emerald-700' },
  mind_map:    { bg: 'bg-cyan-50/70',    border: 'border-cyan-200',    accent: 'border-l-cyan-500',    badge: 'bg-cyan-100 border-cyan-300 text-cyan-800',          label: 'text-cyan-700' },
  key_points:  { bg: 'bg-sky-50/70',     border: 'border-sky-200',     accent: 'border-l-sky-500',     badge: 'bg-sky-100 border-sky-300 text-sky-800',             label: 'text-sky-700' },
  glossary:    { bg: 'bg-blue-50/70',    border: 'border-blue-200',    accent: 'border-l-blue-500',    badge: 'bg-blue-100 border-blue-300 text-blue-800',          label: 'text-blue-700' },
  timeline:    { bg: 'bg-amber-50/70',   border: 'border-amber-200',   accent: 'border-l-amber-400',   badge: 'bg-amber-100 border-amber-300 text-amber-800',       label: 'text-amber-700' },
  quotes:      { bg: 'bg-indigo-50/70',  border: 'border-indigo-200',  accent: 'border-l-indigo-500',  badge: 'bg-indigo-100 border-indigo-300 text-indigo-800',    label: 'text-indigo-700' },
  cheat_sheet: { bg: 'bg-rose-50/70',    border: 'border-rose-200',    accent: 'border-l-rose-500',    badge: 'bg-rose-100 border-rose-300 text-rose-800',          label: 'text-rose-700' },
  flashcards:  { bg: 'bg-purple-50/70',  border: 'border-purple-200',  accent: 'border-l-purple-500',  badge: 'bg-purple-100 border-purple-300 text-purple-800',    label: 'text-purple-700' },
  quiz:        { bg: 'bg-teal-50/70',    border: 'border-teal-200',    accent: 'border-l-teal-500',    badge: 'bg-teal-100 border-teal-300 text-teal-800',          label: 'text-teal-700' },
};

export default function Dashboard() {
  const [file, setFile] = useState(null);
  const [preflight, setPreflight] = useState(null);
  const [inspectingFile, setInspectingFile] = useState(false);
  const [uploadInlineError, setUploadInlineError] = useState('');
  const [windowDragActive, setWindowDragActive] = useState(false);

  const [activeDocId, setActiveDocId] = useState('');
  const [activeFilename, setActiveFilename] = useState('');
  const [isSampleKit, setIsSampleKit] = useState(false);
  const [data, setData] = useState(null);
  const [activeTab, setActiveTab] = useState('summary');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [historyList, setHistoryList] = useState(() => {
    try {
      const localHistory = localStorage.getItem(HISTORY_STORAGE_KEY);
      return localHistory ? JSON.parse(localHistory) : [];
    } catch {
      return [];
    }
  });
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTopicFilter, setActiveTopicFilter] = useState('');
  const [copiedTarget, setCopiedTarget] = useState('');
  const [weakFocusConfig, setWeakFocusConfig] = useState({
    nonce: 0,
    unmasteredCards: false,
    missedQuizKeys: null,
  });

  const {
    loading,
    progressState,
    errorMessage,
    setErrorMessage,
    uploadDocument,
    cancelPipeline,
  } = useDocumentPipeline();

  const {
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
  } = useStudyProgress();

  const resultsRef = useRef(null);
  const copyTimerRef = useRef(null);
  const dragDepthRef = useRef(0);

  const domainHeaders = useMemo(() => detectDomainHeaders(data), [data]);
  const dynamicTab3Title = domainHeaders.tab3Title;
  const dynamicTab4Title = domainHeaders.tab4Title;

  const filteredData = useMemo(
    () => filterAnalyticsByQuery(data, searchQuery),
    [data, searchQuery],
  );

  const activeDocKey = activeDocId || activeFilename || '';
  const activeDocProgress = useMemo(
    () => getDocProgress(activeDocKey),
    [getDocProgress, activeDocKey],
  );
  const readiness = useMemo(
    () => computeStudyReadiness(data, activeDocProgress),
    [data, activeDocProgress],
  );

  // Clean up copy feedback timer on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleSelectFile = useCallback(
    async (chosenFile) => {
      if (!chosenFile) return;
      setErrorMessage('');
      setUploadInlineError('');
      setInspectingFile(true);
      const report = await inspectPdfFile(chosenFile);
      setInspectingFile(false);

      if (!report.valid) {
        setFile(null);
        setPreflight(null);
        setUploadInlineError(report.reason);
        return;
      }

      setFile(chosenFile);
      setPreflight(report);
    },
    [setErrorMessage],
  );

  // Full-window drag-and-drop overlay so users can drop a PDF anywhere
  useEffect(() => {
    const hasFiles = (e) =>
      Array.from(e.dataTransfer?.types || []).includes('Files');

    const onDragEnter = (e) => {
      if (!hasFiles(e) || loading) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setWindowDragActive(true);
    };

    const onDragOver = (e) => {
      if (!hasFiles(e) || loading) return;
      e.preventDefault();
    };

    const onDragLeave = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setWindowDragActive(false);
      }
    };

    const onDrop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setWindowDragActive(false);
      if (!loading && e.dataTransfer?.files?.[0]) {
        void handleSelectFile(e.dataTransfer.files[0]);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [loading, handleSelectFile]);

  const handleClearFile = () => {
    setFile(null);
    setPreflight(null);
    setUploadInlineError('');
    setErrorMessage('');
  };

  const handleUpload = async () => {
    if (!file || !preflight?.valid) return;

    setSearchQuery('');
    setActiveTopicFilter('');
    setData(null);
    setIsSampleKit(false);
    setActiveDocId('');
    setActiveFilename(file.name);
    setWeakFocusConfig({ nonce: 0, unmasteredCards: false, missedQuizKeys: null });

    await uploadDocument(file, (docId, fileName, parsedData) => {
      setActiveDocId(docId);
      setActiveFilename(fileName);
      setIsSampleKit(false);
      setData(parsedData);
      setActiveTab('summary');
      const newHistoryItem = { id: docId, filename: fileName, analytics: parsedData };
      setHistoryList((prev) => {
        const updated = [newHistoryItem, ...prev.filter((item) => item.id !== docId)];
        return saveHistoryWithQuotaProtection(updated);
      });
      setTimeout(() => {
        if (resultsRef.current) {
          resultsRef.current.scrollIntoView({ behavior: 'smooth' });
        }
      }, 200);
    });
  };

  const handleCancelAnalysis = () => {
    cancelPipeline();
    setErrorMessage('Analysis cancelled. You can upload another PDF or open a sample study kit.');
  };

  const loadSampleKit = (kit) => {
    if (!kit) return;
    cancelPipeline();
    setErrorMessage('');
    setUploadInlineError('');
    setSearchQuery('');
    setActiveTopicFilter('');
    setIsSampleKit(true);
    setActiveDocId(kit.id);
    setActiveFilename(kit.filename);
    setData(kit.analytics);
    setActiveTab('summary');
    setWeakFocusConfig({ nonce: 0, unmasteredCards: false, missedQuizKeys: null });
    setTimeout(() => {
      if (resultsRef.current) resultsRef.current.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const handleSwitchToUpload = () => {
    cancelPipeline();
    setData(null);
    setIsSampleKit(false);
    setActiveDocId('');
    setActiveFilename('');
    setSearchQuery('');
    setActiveTopicFilter('');
    setErrorMessage('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const loadArchiveItem = (item) => {
    cancelPipeline();
    setErrorMessage('');
    setSearchQuery('');
    setActiveTopicFilter('');
    setIsSampleKit(false);
    setActiveDocId(item.id || item.filename || '');
    setActiveFilename(item.filename || '');
    setData(item.analytics);
    setActiveTab('summary');
    setWeakFocusConfig({ nonce: 0, unmasteredCards: false, missedQuizKeys: null });
    setTimeout(() => {
      if (resultsRef.current) resultsRef.current.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const handleJumpToTopic = (targetTab, topicLabel) => {
    const cleaned = String(topicLabel || '').trim();
    setSearchQuery(cleaned);
    setActiveTopicFilter(cleaned);
    setActiveTab(targetTab);
    setTimeout(() => {
      if (resultsRef.current) resultsRef.current.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const handleClearTopicFilter = () => {
    setActiveTopicFilter('');
    setSearchQuery('');
  };

  const handleReviewWeakSpots = () => {
    if (!data) return;
    if (readiness.weakFlashcardCount > 0) {
      setSearchQuery('');
      setActiveTopicFilter('');
      setWeakFocusConfig((prev) => ({
        nonce: prev.nonce + 1,
        unmasteredCards: true,
        missedQuizKeys: null,
      }));
      setActiveTab('flashcards');
      return;
    }

    if (readiness.missedQuizCount > 0) {
      const missedKeys = (data.practice_questions || [])
        .map((q, idx) => ({
          id: String(q?.question || '').trim() || `quiz-${idx}`,
          correct_index: q.correct_index,
        }))
        .filter(
          (q) =>
            Object.prototype.hasOwnProperty.call(activeDocProgress.quizAnswers, q.id) &&
            activeDocProgress.quizAnswers[q.id] !== q.correct_index,
        )
        .map((q) => q.id);

      clearQuizAnswers(activeDocKey, missedKeys);
      setSearchQuery('');
      setActiveTopicFilter('');
      setWeakFocusConfig((prev) => ({
        nonce: prev.nonce + 1,
        unmasteredCards: false,
        missedQuizKeys: missedKeys,
      }));
      setActiveTab('quiz');
    }
  };

  const deleteHistoryItem = (id, e) => {
    e.stopPropagation();
    setHistoryList((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      return saveHistoryWithQuotaProtection(updated);
    });
    deleteDocProgress(id);
    if (!isSampleKit && activeDocId === id) {
      setData(null);
      setActiveDocId('');
      setActiveFilename('');
      setSearchQuery('');
      setActiveTopicFilter('');
      setConfirmClearHistory(false);
    }
  };

  const clearAllHistory = () => {
    if (!confirmClearHistory) {
      setConfirmClearHistory(true);
      return;
    }
    setHistoryList([]);
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
    clearAllProgress();
    if (!isSampleKit) {
      setData(null);
      setActiveDocId('');
      setActiveFilename('');
      setSearchQuery('');
      setActiveTopicFilter('');
    }
    setConfirmClearHistory(false);
  };

  const handleDownloadPdfReport = () => {
    if (!data) return;
    setDownloadingPdf(true);
    setErrorMessage('');
    try {
      downloadAnalyticsReport(data, domainHeaders, activeFilename || file?.name || 'pagiverse-report');
    } catch (err) {
      console.error('PDF Compiling error: ', err);
      setErrorMessage('Error generating downloadable report. Please try again.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleCopyText = async (text, targetKey) => {
    if (!text) return;
    let copied = false;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        // Fall through to execCommand fallback (required in restricted iframes)
      }
    }

    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setErrorMessage('');
      setCopiedTarget(targetKey);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedTarget(''), 2000);
    } else {
      setErrorMessage('Unable to copy to clipboard in this browser context.');
    }
  };

  const handleCopyActiveSection = () => {
    const markdown = formatSectionAsMarkdown(
      activeTab,
      filteredData,
      domainHeaders,
      activeFilename,
    );
    handleCopyText(markdown, `section:${activeTab}`);
  };

  const handleExportAnkiCsv = () => {
    const cards = filteredData?.flashcards || [];
    if (cards.length === 0) return;
    exportFlashcardsAnkiCsv(cards, activeFilename || file?.name || 'pagiverse-flashcards');
  };

  const handleExportFullMarkdown = () => {
    if (!data) return;
    exportFullStudyKitMarkdown(data, domainHeaders, activeFilename || file?.name || 'pagiverse-study-kit');
  };

  const activeMatchCount = useMemo(() => {
    if (!filteredData) return 0;
    switch (activeTab) {
      case 'summary':
        return Object.values(filteredData.summaryMap || {}).reduce((acc, arr) => acc + arr.length, 0);
      case 'mind_map':
        return countMindMapNodes(filteredData.mind_map);
      case 'key_points':
        return filteredData.key_points.length;
      case 'glossary':
        return filteredData.glossary.length;
      case 'timeline':
        return filteredData.timeline_dates.length;
      case 'quotes':
        return filteredData.historians_quotes.length;
      case 'cheat_sheet':
        return filteredData.cheat_sheet.length;
      case 'flashcards':
        return filteredData.flashcards.length;
      case 'quiz':
        return filteredData.practice_questions.length;
      default:
        return 0;
    }
  }, [activeTab, filteredData]);

  const renderSummaryBlocks = () => {
    const pageMap = filteredData?.summaryMap || {};
    const headers = Object.keys(pageMap).filter((h) => pageMap[h]?.length > 0);

    if (headers.length === 0) {
      return (
        <div className="text-xs font-semibold text-slate-400 py-10 text-center tracking-wide">
          {searchQuery
            ? `No page summaries matched "${searchQuery}".`
            : 'No summary datasets available for this document.'}
        </div>
      );
    }

    const badgeColors = [
      'bg-emerald-100 border-emerald-300 text-emerald-800',
      'bg-teal-100 border-teal-300 text-teal-800',
      'bg-cyan-100 border-cyan-300 text-cyan-800',
      'bg-sky-100 border-sky-300 text-sky-800',
      'bg-indigo-100 border-indigo-300 text-indigo-800',
      'bg-violet-100 border-violet-300 text-violet-800',
    ];

    return (
      <div className="space-y-6">
        {headers.map((header, index) => {
          const bullets = pageMap[header];
          const cardMarkdown = `### ${header}\n${bullets.map((b) => `- ${b}`).join('\n')}`;
          const copyKey = `summary:${header}`;
          const isCopied = copiedTarget === copyKey;

          const isReviewed = activeDocProgress.reviewedPages.includes(header);

          return (
            <div key={header} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.18em] px-4 py-2 rounded-xl border ${badgeColors[index % badgeColors.length]}`}>
                  <span className="opacity-70">✦</span> {header}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={isReviewed}
                    aria-label={isReviewed ? `Mark ${header} as unreviewed` : `Mark ${header} as reviewed`}
                    onClick={() => togglePageReviewed(activeDocKey, header)}
                    className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                      isReviewed
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-white border-slate-200 text-slate-400 hover:text-emerald-700 hover:border-emerald-200'
                    }`}
                  >
                    <CheckCircle2 size={13} />
                    <span>{isReviewed ? 'Reviewed' : 'Mark Read'}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Copy ${header} as Markdown`}
                    onClick={() => handleCopyText(cardMarkdown, copyKey)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 hover:text-emerald-700 px-2.5 py-1.5 rounded-lg hover:bg-emerald-50 transition-colors cursor-pointer"
                  >
                    {isCopied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                    <span>{isCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
              <div className="bg-white border border-slate-200 border-l-4 border-l-emerald-500 rounded-2xl p-6 shadow-sm">
                <ul className="space-y-2.5">
                  {bullets.map((bullet, bIdx) => (
                    <li
                      key={bIdx}
                      className="flex items-start gap-3 text-slate-700 font-medium text-[14.5px] leading-relaxed"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-2.5 shrink-0" />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const tabs = [
    { key: 'summary',     icon: FileText,       label: 'Page Summaries',       sub: 'Granular index bounds',    pal: TAB_PALETTE.summary },
    { key: 'mind_map',    icon: Network,        label: 'Concept Mind Map',     sub: 'Interactive topic tree',   pal: TAB_PALETTE.mind_map },
    { key: 'key_points',  icon: BookOpen,       label: 'Deep Insights Matrix', sub: 'Micro factual metrics',    pal: TAB_PALETTE.key_points },
    { key: 'glossary',    icon: BookMarked,     label: 'Glossary & Formulas',  sub: 'Key terms & self-test',    pal: TAB_PALETTE.glossary },
    { key: 'timeline',    icon: Calendar,       label: dynamicTab3Title,       sub: domainHeaders.tab3Sub,      pal: TAB_PALETTE.timeline },
    { key: 'quotes',      icon: Layers,         label: dynamicTab4Title,       sub: domainHeaders.tab4Sub,      pal: TAB_PALETTE.quotes },
    { key: 'cheat_sheet', icon: Sparkles,       label: 'Exam Cheat-Sheet',     sub: 'Formula blocks compiler',  pal: TAB_PALETTE.cheat_sheet },
    { key: 'flashcards',  icon: HelpCircle,     label: 'Active Flashcards',    sub: 'Active-recall study deck', pal: TAB_PALETTE.flashcards },
    { key: 'quiz',        icon: ClipboardCheck, label: 'Practice Quiz',        sub: 'Interactive MCQs & score', pal: TAB_PALETTE.quiz },
  ];

  const activeTabMeta = tabs.find((t) => t.key === activeTab) || tabs[0];

  return (
    <div
      className="min-h-screen bg-slate-50 text-slate-800 selection:bg-emerald-200 p-4 md:p-6 relative"
      style={{ fontFamily: "'DM Sans', 'Outfit', system-ui, sans-serif" }}
    >
      {/* ── FULL-WINDOW DRAG-AND-DROP OVERLAY ── */}
      {windowDragActive && (
        <div
          aria-live="assertive"
          className="fixed inset-0 z-50 bg-emerald-950/30 backdrop-blur-[2px] flex items-center justify-center p-6 pointer-events-none"
        >
          <div className="bg-white border-2 border-dashed border-emerald-500 rounded-3xl px-10 py-10 shadow-2xl text-center space-y-3 max-w-md w-full">
            <div className="w-14 h-14 bg-emerald-100 rounded-2xl flex items-center justify-center text-emerald-600 mx-auto">
              <Upload size={26} />
            </div>
            <h2 className="text-base font-extrabold text-slate-900">Drop PDF Anywhere to Inspect</h2>
            <p className="text-xs font-medium text-slate-500">
              Instant client-side verification &amp; page estimate before uploading.
            </p>
          </div>
        </div>
      )}

      {/* ── NAVBAR ── */}
      <header className="max-w-[1640px] mx-auto flex justify-between items-center gap-3 bg-white border border-slate-200 rounded-2xl px-4 sm:px-5 py-3.5 sm:py-4 mb-6 shadow-sm">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-slate-600 hover:text-emerald-700 text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
            <span className="hidden sm:inline">{sidebarOpen ? 'Hide Sidebar' : 'Show Sidebar'}</span>
          </button>
          <div className="w-9 h-9 bg-gradient-to-tr from-emerald-400 to-teal-500 rounded-xl flex items-center justify-center shadow-md text-white shrink-0">
            <Sparkles size={18} />
          </div>
          <h1 className="text-[18px] font-black text-slate-900 tracking-tight truncate">Pagiverse</h1>
        </div>
        {data && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportFullMarkdown}
              title="Export complete study kit with Mermaid mind map as Markdown"
              className="hidden md:inline-flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-emerald-300 text-slate-700 hover:text-emerald-800 text-xs font-bold px-3.5 py-2.5 rounded-xl transition-all cursor-pointer whitespace-nowrap"
            >
              <FileDown size={14} />
              <span>Export Study Kit (.md)</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdfReport}
              disabled={downloadingPdf}
              className="flex items-center gap-2 bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-xs font-bold px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-xl shadow-md hover:shadow-emerald-400/30 hover:from-emerald-600 hover:to-teal-600 transition-all disabled:opacity-60 cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
            >
              <Download size={14} />
              <span className="hidden sm:inline">{downloadingPdf ? 'Compiling Report...' : 'Download PDF Report'}</span>
              <span className="sm:hidden">{downloadingPdf ? 'Compiling...' : 'PDF Report'}</span>
            </button>
          </div>
        )}
      </header>

      {/* ── INLINE ERROR BANNER ── */}
      {errorMessage && (
        <div
          role="alert"
          className="max-w-[1640px] mx-auto mb-5 flex items-center justify-between gap-3 bg-rose-50 border border-rose-200 border-l-4 border-l-rose-500 text-rose-900 rounded-2xl px-5 py-3.5 shadow-sm"
        >
          <div className="flex items-center gap-3 min-w-0">
            <AlertCircle size={18} className="text-rose-500 shrink-0" />
            <p className="text-xs font-semibold leading-snug">{errorMessage}</p>
          </div>
          <button
            type="button"
            aria-label="Dismiss error message"
            onClick={() => setErrorMessage('')}
            className="p-1.5 rounded-lg text-rose-400 hover:text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer shrink-0"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* ── MAIN GRID ── */}
      <main className={`max-w-[1640px] mx-auto grid gap-6 transition-all ${sidebarOpen ? 'grid-cols-1 lg:grid-cols-[300px_1fr]' : 'grid-cols-1'}`}>
        {/* ── LEFT SIDEBAR ── */}
        {sidebarOpen && (
          <aside className={`flex flex-col gap-5 ${!data && !loading ? 'order-2 lg:order-1' : ''}`}>
            {/* COMPACT SIDEBAR UPLOAD ZONE (shown once a document is active or processing) */}
            {(data || loading) && (
              <PdfUploadCard
                variant="compact"
                file={file}
                preflight={preflight}
                inspecting={inspectingFile}
                loading={loading}
                inlineError={uploadInlineError}
                onSelectFile={handleSelectFile}
                onClearFile={handleClearFile}
                onSubmitUpload={handleUpload}
                onLoadSample={loadSampleKit}
              />
            )}

            {/* COLLAPSIBLE NAV LIST SLIDER */}
            {data && (
              <nav aria-label="Analytics sections" className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                <button
                  type="button"
                  aria-expanded={!navCollapsed}
                  onClick={() => setNavCollapsed(!navCollapsed)}
                  className="w-full flex items-center justify-between px-5 py-3.5 text-[11px] font-extrabold text-slate-500 uppercase tracking-[0.15em] hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <span>Navigation Views</span>
                  {navCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                </button>
                {!navCollapsed && (
                  <div className="px-3 pb-3 space-y-1.5 border-t border-slate-100 pt-2">
                    {tabs.map(({ key, icon: Icon, label, sub, pal }) => {
                      const isActive = activeTab === key;
                      return (
                        <button
                          type="button"
                          key={key}
                          onClick={() => {
                            setActiveTab(key);
                            if (resultsRef.current) {
                              resultsRef.current.scrollIntoView({ behavior: 'smooth' });
                            }
                          }}
                          className={`w-full text-left px-3.5 py-3 rounded-xl border transition-all flex items-center justify-between group cursor-pointer ${
                            isActive
                              ? `${pal.bg} ${pal.border} shadow-sm`
                              : 'bg-slate-50/50 border-transparent hover:bg-slate-50 hover:border-slate-200'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon size={14} className={isActive ? pal.label : 'text-slate-400'} />
                            <div className="truncate">
                              <p className={`text-[11px] font-bold tracking-tight truncate leading-tight ${isActive ? 'text-slate-900' : 'text-slate-600'}`}>{label}</p>
                              <p className={`text-[10px] font-medium truncate leading-tight mt-0.5 ${isActive ? 'text-slate-500' : 'text-slate-400'}`}>{sub}</p>
                            </div>
                          </div>
                          {key === 'mind_map' ? (
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ml-1 ${pal.badge}`}>
                              {data.mind_map?.branches?.length ?? 0}
                            </span>
                          ) : key === 'glossary' ? (
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ml-1 ${pal.badge}`}>
                              {filteredData?.glossary?.length ?? data.glossary?.length ?? 0}
                            </span>
                          ) : key === 'flashcards' ? (
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ml-1 ${pal.badge}`}>
                              {filteredData?.flashcards?.length ?? data.flashcards?.length ?? 0}
                            </span>
                          ) : key === 'quiz' ? (
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ml-1 ${pal.badge}`}>
                              {filteredData?.practice_questions?.length ?? data.practice_questions?.length ?? 0}
                            </span>
                          ) : (
                            <ChevronRight size={11} className={`shrink-0 transition-transform ${isActive ? pal.label : 'text-slate-300'} group-hover:translate-x-0.5`} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </nav>
            )}

            {/* ANALYSIS ARCHIVE REPOSITORY */}
            <ArchiveSidebar
              historyList={historyList}
              activeDocId={activeDocId}
              isSampleKit={isSampleKit}
              allProgress={allProgress}
              confirmClearHistory={confirmClearHistory}
              onLoadItem={loadArchiveItem}
              onDeleteItem={deleteHistoryItem}
              onClearAll={clearAllHistory}
              onCancelClear={() => setConfirmClearHistory(false)}
              onOpenFirstSample={() => loadSampleKit(SAMPLE_STUDY_KITS[0])}
            />
          </aside>
        )}

        {/* ── LIVE SSE PROGRESS STEPPER ── */}
        {loading && (
          <ProgressStepper
            progressState={progressState}
            filename={activeFilename || file?.name || ''}
            onCancel={handleCancelAnalysis}
          />
        )}

        {/* ── INTERACTIVE FIRST-LOAD LAUNCHPAD ── */}
        {!data && !loading && (
          <div className="order-1 lg:order-2 min-w-0">
            <WelcomeWorkspace
              file={file}
              preflight={preflight}
              inspecting={inspectingFile}
              loading={loading}
              inlineError={uploadInlineError}
              onSelectFile={handleSelectFile}
              onClearFile={handleClearFile}
              onSubmitUpload={handleUpload}
              onLoadSample={loadSampleKit}
            />
          </div>
        )}

        {/* ── RESULTS PANEL ── */}
        {data && filteredData && !loading && (
          <div ref={resultsRef} className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm flex-1">
            {/* SAMPLE KIT BANNER */}
            {isSampleKit && (
              <div className="bg-emerald-50/80 border-b border-emerald-200/80 px-5 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.14em] bg-emerald-600 text-white px-2.5 py-0.5 rounded-full">
                    <Sparkles size={10} /> Sample Study Kit
                  </span>
                  <span className="font-medium text-emerald-900">
                    Exploring interactive demo data — progress saves automatically.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleSwitchToUpload}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 hover:text-emerald-950 bg-white border border-emerald-300 hover:border-emerald-400 px-3 py-1 rounded-lg transition-colors cursor-pointer"
                >
                  <Upload size={12} /> Upload Your Own PDF
                </button>
              </div>
            )}

            {/* RESULTS UTILITY TOOLBAR */}
            <div className="border-b border-slate-100 px-5 sm:px-8 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/40">
              <div className="min-w-0">
                <h2 className="text-sm font-extrabold text-slate-900 tracking-tight truncate">
                  {activeTabMeta.label}
                </h2>
                {activeFilename && (
                  <p className="text-[11px] font-medium text-slate-400 truncate mt-0.5">
                    {activeFilename}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Search / Filter input */}
                <div className="relative flex-1 sm:flex-initial sm:w-56">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="search"
                    aria-label="Search study notes"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      if (activeTopicFilter && e.target.value !== activeTopicFilter) {
                        setActiveTopicFilter('');
                      }
                    }}
                    placeholder="Filter study notes..."
                    className="w-full pl-8 pr-7 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-xl text-slate-700 placeholder:text-slate-400 focus:outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 transition-all"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search filter"
                      onClick={() => {
                        setSearchQuery('');
                        setActiveTopicFilter('');
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                {searchQuery && (
                  <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg whitespace-nowrap">
                    {activeMatchCount} {activeMatchCount === 1 ? 'match' : 'matches'}
                  </span>
                )}

                {/* Copy active tab as Markdown */}
                <button
                  type="button"
                  onClick={handleCopyActiveSection}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-emerald-700 bg-white border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/50 px-3 py-1.5 rounded-xl transition-all cursor-pointer whitespace-nowrap"
                >
                  {copiedTarget === `section:${activeTab}` ? (
                    <>
                      <Check size={13} className="text-emerald-600" />
                      <span className="text-emerald-700">Copied MD</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} />
                      <span>Copy Markdown</span>
                    </>
                  )}
                </button>

                {/* Anki CSV export when viewing flashcards */}
                {activeTab === 'flashcards' && filteredData.flashcards.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportAnkiCsv}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-purple-700 bg-purple-50 border border-purple-200 hover:bg-purple-100 px-3 py-1.5 rounded-xl transition-all cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet size={13} />
                    <span>Export Anki CSV</span>
                  </button>
                )}
              </div>
            </div>

            {/* ACTIVE TOPIC FILTER BANNER (from Mind Map 1-click jump) */}
            {activeTopicFilter && (
              <div className="border-b border-cyan-200/80 bg-cyan-50/70 px-5 sm:px-8 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-cyan-950 min-w-0">
                  <Filter size={13} className="text-cyan-700 shrink-0" />
                  <span className="font-medium truncate">
                    Filtered by mind map topic: <strong className="font-extrabold">{activeTopicFilter}</strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleClearTopicFilter}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-900 bg-white hover:bg-cyan-100 border border-cyan-300 px-2.5 py-1 rounded-lg transition-colors cursor-pointer shrink-0"
                >
                  <X size={12} /> Clear Topic Filter
                </button>
              </div>
            )}

            {/* STUDY READINESS STRIP */}
            <div className="border-b border-slate-100 px-5 sm:px-8 py-2.5 bg-white flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-semibold text-slate-600">
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-slate-800">Study Readiness</span>
                  <div className="w-20 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full transition-all duration-300"
                      style={{ width: `${readiness.readinessPct}%` }}
                    />
                  </div>
                  <span className="font-extrabold text-emerald-700 tabular-nums">
                    {readiness.readinessPct}%
                  </span>
                </div>

                <span className="text-slate-200 hidden sm:inline">|</span>
                <span className="tabular-nums">
                  Pages <strong className="text-slate-800">{readiness.pagesReviewed}/{readiness.totalPages}</strong>
                </span>
                <span className="tabular-nums">
                  Flashcards <strong className="text-purple-700">{readiness.flashcardsMastered}/{readiness.totalFlashcards}</strong>
                </span>
                {readiness.totalQuiz > 0 && (
                  <span className="tabular-nums">
                    Quiz Best{' '}
                    <strong className="text-teal-700">
                      {readiness.bestQuizScore !== null
                        ? `${readiness.bestQuizScore}%`
                        : readiness.quizAnswered > 0
                          ? `${readiness.quizAccuracy}%`
                          : '—'}
                    </strong>
                  </span>
                )}
              </div>

              {readiness.totalWeakSpots > 0 && (
                <button
                  type="button"
                  onClick={handleReviewWeakSpots}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 px-3 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Target size={12} />
                  Review Weak Spots ({readiness.totalWeakSpots})
                </button>
              )}
            </div>

            <div className="p-6 md:p-8 space-y-8 bg-white">
              {/* PAGE SUMMARIES */}
              {activeTab === 'summary' && (
                <section key="summary" className="space-y-6 animate-fadeIn">
                  {renderSummaryBlocks()}
                </section>
              )}

              {/* INTERACTIVE CONCEPT MIND MAP */}
              {activeTab === 'mind_map' && (
                <section key="mind_map" className="animate-fadeIn">
                  <MindMapViewer
                    key={activeDocKey || 'mindmap'}
                    mindMap={filteredData.mind_map}
                    searchQuery={searchQuery}
                    visitedNodes={activeDocProgress.visitedNodes}
                    onVisitNode={(nodeId) => markNodeVisited(activeDocKey, nodeId)}
                    onJumpToTopic={handleJumpToTopic}
                    sourceFilename={activeFilename || file?.name || 'pagiverse-mindmap'}
                  />
                </section>
              )}

              {/* DEEP INSIGHTS MATRIX */}
              {activeTab === 'key_points' && (
                <section key="key_points" className="space-y-4 animate-fadeIn">
                  {filteredData.key_points.length > 0 ? (
                    <div className="grid grid-cols-1 gap-3">
                      {filteredData.key_points.map((item, idx) => (
                        <div key={idx} className="flex gap-4 p-4 bg-sky-50/80 border border-sky-200 border-l-4 border-l-sky-500 rounded-2xl">
                          <span className="text-xs font-extrabold text-sky-600 mt-0.5 shrink-0 w-6 text-right">
                            {String(idx + 1).padStart(2, '0')}.
                          </span>
                          <p className="text-[14.5px] font-medium text-slate-800 leading-relaxed">{item}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs font-semibold text-slate-400 py-10 text-center">
                      {searchQuery ? `No deep insights matched "${searchQuery}".` : 'No deep insights extracted for this document.'}
                    </p>
                  )}
                </section>
              )}

              {/* GLOSSARY & FORMULAS */}
              {activeTab === 'glossary' && (
                <section key="glossary" className="animate-fadeIn">
                  <GlossaryPanel
                    key={activeDocKey || 'glossary'}
                    items={filteredData.glossary}
                    searchQuery={searchQuery}
                    onCopyText={handleCopyText}
                    copiedTarget={copiedTarget}
                  />
                </section>
              )}

              {/* TIMELINE */}
              {activeTab === 'timeline' && (
                <section key="timeline" className="space-y-4 animate-fadeIn">
                  {filteredData.timeline_dates.length > 0 ? (
                    <div className="border-l-2 border-amber-300 pl-5 ml-2 space-y-3 relative">
                      {filteredData.timeline_dates.map((dateEvent, idx) => (
                        <div key={idx} className="relative p-4 bg-amber-50/80 border border-amber-200 border-l-4 border-l-amber-400 rounded-xl shadow-sm">
                          <div className="absolute -left-[29px] top-4 w-3 h-3 rounded-full bg-amber-400 border-2 border-white shadow-sm" />
                          <p className="text-[14.5px] font-medium text-amber-950 leading-relaxed">{dateEvent}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs font-semibold text-slate-400 py-10 text-center">
                      {searchQuery ? `No timeline entries matched "${searchQuery}".` : 'No chronological dates or milestones extracted for this document.'}
                    </p>
                  )}
                </section>
              )}

              {/* QUOTES / LAWS / ACTS */}
              {activeTab === 'quotes' && (
                <section key="quotes" className="space-y-4 animate-fadeIn">
                  {filteredData.historians_quotes.length > 0 ? (
                    <div className="grid grid-cols-1 gap-4">
                      {filteredData.historians_quotes.map((quoteText, idx) => (
                        <div key={idx} className="relative p-5 bg-indigo-50/80 border border-indigo-200 border-l-4 border-l-indigo-500 rounded-2xl">
                          <span className="absolute right-4 top-2 text-5xl font-serif text-indigo-200 select-none leading-none">&ldquo;</span>
                          <p className="text-[14.5px] font-medium text-indigo-950 leading-relaxed pr-8">{quoteText}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs font-semibold text-slate-400 py-10 text-center">
                      {searchQuery ? `No quotes or rules matched "${searchQuery}".` : 'No quotes, laws, or acts extracted for this document.'}
                    </p>
                  )}
                </section>
              )}

              {/* CHEAT SHEET */}
              {activeTab === 'cheat_sheet' && (
                <section key="cheat_sheet" className="space-y-4 animate-fadeIn">
                  {filteredData.cheat_sheet.length > 0 ? (
                    <div className="grid grid-cols-1 gap-3">
                      {filteredData.cheat_sheet.map((point, idx) => (
                        <div key={idx} className="flex gap-3 p-4 bg-rose-50/80 border border-rose-200 border-l-4 border-l-rose-500 rounded-2xl items-start">
                          <span className="w-2 h-2 rounded-full bg-rose-500 mt-2 shrink-0" />
                          <p className="text-[14.5px] font-medium text-rose-950 leading-relaxed">{point}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs font-semibold text-slate-400 py-10 text-center">
                      {searchQuery ? `No cheat-sheet entries matched "${searchQuery}".` : 'No cheat-sheet items extracted for this document.'}
                    </p>
                  )}
                </section>
              )}

              {/* FLASHCARDS */}
              {activeTab === 'flashcards' && (
                <section key="flashcards" className="animate-fadeIn">
                  <FlashcardDeck
                    key={`${activeDocKey || 'deck'}-${weakFocusConfig.nonce}`}
                    cards={filteredData.flashcards}
                    searchQuery={searchQuery}
                    persistedRatings={activeDocProgress.flashcardRatings}
                    onRateCard={(cardKey, level) => setFlashcardRating(activeDocKey, cardKey, level)}
                    onResetRatings={() => resetFlashcardProgress(activeDocKey)}
                    initialUnmasteredOnly={weakFocusConfig.unmasteredCards}
                  />
                </section>
              )}

              {/* PRACTICE QUIZ */}
              {activeTab === 'quiz' && (
                <section key="quiz" className="animate-fadeIn">
                  <PracticeQuiz
                    key={`${activeDocKey || 'quiz'}-${weakFocusConfig.nonce}`}
                    questions={filteredData.practice_questions}
                    searchQuery={searchQuery}
                    persistedAnswers={activeDocProgress.quizAnswers}
                    onSelectAnswer={(qId, optIdx, accuracyIfComplete) =>
                      setQuizAnswer(activeDocKey, qId, optIdx, accuracyIfComplete)
                    }
                    onClearAnswers={(keys) => clearQuizAnswers(activeDocKey, keys)}
                    initialMissedKeys={weakFocusConfig.missedQuizKeys}
                  />
                </section>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}