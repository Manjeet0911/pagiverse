import { useMemo, useRef, useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Download,
  ChevronRight,
  ChevronDown,
  FileText,
  HelpCircle,
  ClipboardCheck,
  CheckCircle2,
  Network,
  BookOpen,
  ChevronsDownUp,
  ChevronsUpDown,
} from 'lucide-react';
import {
  BRANCH_PALETTES,
  layoutMindMapTree,
  exportMindMapSvg,
} from '../utils/mindMapLayout.js';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 1.6;
const ZOOM_STEP = 0.15;

export default function MindMapViewer({
  mindMap,
  searchQuery = '',
  visitedNodes = [],
  onVisitNode,
  onJumpToTopic,
  sourceFilename = '',
}) {
  const [collapsedIds, setCollapsedIds] = useState(() => new Set());
  const [selectedNodeId, setSelectedNodeId] = useState(() => mindMap?.id || 'root');
  const [zoom, setZoom] = useState(0.92);
  const [pan, setPan] = useState({ x: 18, y: 18 });
  const [isDragging, setIsDragging] = useState(false);

  const viewportRef = useRef(null);
  const dragRef = useRef(null);

  const visitedSet = useMemo(() => new Set(Array.isArray(visitedNodes) ? visitedNodes : []), [visitedNodes]);

  const layout = useMemo(
    () => layoutMindMapTree(mindMap, collapsedIds),
    [mindMap, collapsedIds],
  );

  const selectedNode = useMemo(() => {
    if (layout.nodes.length === 0) return null;
    return layout.nodes.find((n) => n.id === selectedNodeId) || layout.nodes[0];
  }, [layout.nodes, selectedNodeId]);

  const visitedCount = useMemo(() => {
    if (!mindMap || !mindMap.label) return 0;
    const validIds = new Set([mindMap.id || 'root']);
    for (const branch of mindMap.branches || []) {
      const bId = branch?.id;
      if (bId) validIds.add(bId);
      for (const leaf of branch?.leaves || []) {
        if (leaf?.id) validIds.add(leaf.id);
      }
    }
    let count = 0;
    for (const id of visitedSet) {
      if (validIds.has(id)) count += 1;
    }
    return count;
  }, [mindMap, visitedSet]);

  if (!mindMap || !mindMap.label || !Array.isArray(mindMap.branches) || mindMap.branches.length === 0) {
    return (
      <div className="py-12 px-6 text-center bg-slate-50/70 border border-slate-200 border-dashed rounded-2xl space-y-2.5">
        <div className="w-11 h-11 rounded-2xl bg-cyan-50 border border-cyan-200 text-cyan-600 flex items-center justify-center mx-auto">
          <Network size={20} />
        </div>
        <p className="text-sm font-bold text-slate-700">
          {searchQuery
            ? `No mind map concepts matched "${searchQuery}".`
            : 'No concept mind map available for this document.'}
        </p>
        <p className="text-xs font-medium text-slate-500 max-w-md mx-auto">
          {searchQuery
            ? 'Clear the search filter to view the full concept hierarchy.'
            : 'Re-analyze this PDF to generate an interactive 3-level topic hierarchy.'}
        </p>
      </div>
    );
  }

  const allBranchesCollapsed =
    layout.branchIds.length > 0 && layout.branchIds.every((id) => collapsedIds.has(id));

  const toggleBranch = (branchId) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(branchId)) {
        next.delete(branchId);
      } else {
        next.add(branchId);
      }
      return next;
    });
  };

  const handleToggleAllBranches = () => {
    if (allBranchesCollapsed) {
      setCollapsedIds(new Set());
    } else {
      setCollapsedIds(new Set(layout.branchIds));
    }
  };

  const handleSelectNode = (node) => {
    setSelectedNodeId(node.id);
    onVisitNode?.(node.id);
  };

  const handleZoomIn = () => {
    setZoom((prev) => Math.min(MAX_ZOOM, Number((prev + ZOOM_STEP).toFixed(2))));
  };

  const handleZoomOut = () => {
    setZoom((prev) => Math.max(MIN_ZOOM, Number((prev - ZOOM_STEP).toFixed(2))));
  };

  const handleFitToScreen = () => {
    const el = viewportRef.current;
    if (!el || layout.width === 0 || layout.height === 0) {
      setZoom(0.92);
      setPan({ x: 18, y: 18 });
      return;
    }
    const vw = el.clientWidth;
    const vh = el.clientHeight;
    const scaleX = (vw - 32) / layout.width;
    const scaleY = (vh - 32) / layout.height;
    const nextZoom = Math.min(1.05, Math.max(MIN_ZOOM, Number(Math.min(scaleX, scaleY).toFixed(2))));
    const nextX = Math.max(12, Math.round((vw - layout.width * nextZoom) / 2));
    const nextY = Math.max(12, Math.round((vh - layout.height * nextZoom) / 2));
    setZoom(nextZoom);
    setPan({ x: nextX, y: nextY });
  };

  const handlePointerDown = (e) => {
    if (e.target.closest('button')) return;
    setIsDragging(true);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setPan({
      x: Math.round(dragRef.current.originX + dx),
      y: Math.round(dragRef.current.originY + dy),
    });
  };

  const handlePointerUp = (e) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setIsDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const tierLabel =
    selectedNode?.tier === 'root'
      ? 'Core Document Topic'
      : selectedNode?.tier === 'branch'
        ? 'Primary Branch'
        : 'Sub-Concept';

  return (
    <div className="space-y-4">
      {/* TOOLBAR */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 border border-slate-200 rounded-2xl px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={handleZoomOut}
            disabled={zoom <= MIN_ZOOM}
            className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-emerald-700 hover:border-emerald-300 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <ZoomOut size={14} />
          </button>
          <span
            aria-label="Current zoom level"
            className="text-[11px] font-bold text-slate-600 tabular-nums min-w-[44px] text-center"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={handleZoomIn}
            disabled={zoom >= MAX_ZOOM}
            className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-emerald-700 hover:border-emerald-300 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <ZoomIn size={14} />
          </button>
          <button
            type="button"
            aria-label="Fit mind map to screen"
            onClick={handleFitToScreen}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-emerald-700 bg-white border border-slate-200 hover:border-emerald-300 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
          >
            <Maximize2 size={12} />
            <span>Fit</span>
          </button>
          <button
            type="button"
            onClick={handleToggleAllBranches}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-cyan-700 bg-white border border-slate-200 hover:border-cyan-300 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
          >
            {allBranchesCollapsed ? <ChevronsUpDown size={12} /> : <ChevronsDownUp size={12} />}
            <span>{allBranchesCollapsed ? 'Expand All' : 'Collapse All'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
            <strong className="text-emerald-700">{visitedCount}</strong>/{layout.totalNodeCount} explored
          </span>
          <button
            type="button"
            onClick={() => exportMindMapSvg(mindMap, collapsedIds, sourceFilename)}
            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-cyan-800 bg-cyan-50 border border-cyan-200 hover:bg-cyan-100 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
          >
            <Download size={12} />
            <span>Download SVG</span>
          </button>
        </div>
      </div>

      {/* CANVAS + NODE INSPECTOR */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_300px] gap-4 items-stretch">
        {/* INTERACTIVE PAN/ZOOM VIEWPORT */}
        <div
          ref={viewportRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`relative h-[440px] sm:h-[510px] rounded-2xl border border-slate-200 overflow-hidden select-none touch-none bg-slate-50/70 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px] ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <div className="absolute left-3 bottom-3 z-10 pointer-events-none bg-white/90 backdrop-blur-sm border border-slate-200 rounded-lg px-2.5 py-1 text-[10.5px] font-medium text-slate-500">
            Drag canvas to pan &bull; Click any node to inspect
          </div>

          <div
            style={{
              width: layout.width,
              height: layout.height,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: '0 0',
            }}
            className="relative"
          >
            {/* CURVED BEZIER CONNECTORS */}
            <svg
              width={layout.width}
              height={layout.height}
              className="absolute inset-0 pointer-events-none overflow-visible"
              aria-hidden="true"
            >
              {layout.edges.map((edge) => {
                const pal = BRANCH_PALETTES[edge.colorIndex % BRANCH_PALETTES.length];
                const isHighlighted =
                  selectedNode &&
                  (edge.from === selectedNode.id || edge.to === selectedNode.id);
                return (
                  <path
                    key={edge.id}
                    d={edge.path}
                    fill="none"
                    stroke={pal.stroke}
                    strokeWidth={isHighlighted ? 3 : 2}
                    strokeOpacity={isHighlighted ? 0.95 : 0.45}
                    strokeLinecap="round"
                  />
                );
              })}
            </svg>

            {/* INTERACTIVE NODE CARDS */}
            {layout.nodes.map((node) => {
              const pal = BRANCH_PALETTES[node.colorIndex % BRANCH_PALETTES.length];
              const isSelected = selectedNode?.id === node.id;
              const isVisited = visitedSet.has(node.id);
              const isRoot = node.tier === 'root';
              const isBranch = node.tier === 'branch';

              return (
                <div
                  key={node.id}
                  style={{
                    left: node.x,
                    top: node.y,
                    width: node.width,
                    height: node.height,
                  }}
                  className="absolute flex items-center"
                >
                  <button
                    type="button"
                    onClick={() => handleSelectNode(node)}
                    aria-pressed={isSelected}
                    style={
                      !isRoot
                        ? {
                            backgroundColor: isBranch ? pal.fill : pal.leafFill,
                            borderColor: isSelected ? pal.stroke : isBranch ? pal.border : pal.leafBorder,
                            color: isBranch ? pal.text : '#1e293b',
                          }
                        : undefined
                    }
                    className={`w-full h-full rounded-xl border-2 px-3.5 py-2 text-left transition-all flex flex-col justify-center gap-0.5 cursor-pointer shadow-sm hover:shadow-md ${
                      isRoot
                        ? isSelected
                          ? 'bg-slate-900 border-emerald-400 text-white ring-4 ring-emerald-200/70'
                          : 'bg-slate-900 border-emerald-500/80 text-white'
                        : isSelected
                          ? 'ring-4 ring-slate-900/10 shadow-md'
                          : ''
                    } ${isBranch && node.leafCount > 0 ? 'pr-8' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <span
                        className={`leading-snug line-clamp-2 ${
                          isRoot
                            ? 'text-[12.5px] font-extrabold tracking-tight'
                            : isBranch
                              ? 'text-[12px] font-bold'
                              : 'text-[11.5px] font-semibold'
                        }`}
                      >
                        {node.label}
                      </span>
                      {isVisited && (
                        <CheckCircle2
                          size={12}
                          className={`shrink-0 mt-0.5 ${isRoot ? 'text-emerald-400' : 'text-emerald-600'}`}
                        />
                      )}
                    </div>
                    {(node.page_ref || (isBranch && node.collapsed && node.leafCount > 0)) && (
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold opacity-75 truncate">
                        {node.page_ref && <span>{node.page_ref}</span>}
                        {isBranch && node.collapsed && node.leafCount > 0 && (
                          <span className="px-1.5 py-0.2 rounded bg-white/80 text-slate-700 border border-slate-200">
                            +{node.leafCount} hidden
                          </span>
                        )}
                      </div>
                    )}
                  </button>

                  {isBranch && node.leafCount > 0 && (
                    <button
                      type="button"
                      aria-label={
                        node.collapsed
                          ? `Expand ${node.label}`
                          : `Collapse ${node.label}`
                      }
                      aria-expanded={!node.collapsed}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleBranch(node.id);
                      }}
                      className="absolute -right-3 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-white border border-slate-300 shadow-sm flex items-center justify-center text-slate-600 hover:text-slate-900 hover:border-slate-400 transition-colors cursor-pointer z-10"
                    >
                      {node.collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* NODE INSPECTOR DRAWER */}
        {selectedNode && (
          <aside
            aria-label="Selected concept details"
            className="bg-slate-50/80 border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-5"
          >
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-cyan-800 bg-cyan-100 border border-cyan-200 px-2.5 py-1 rounded-lg">
                  {tierLabel}
                </span>
                {selectedNode.page_ref && (
                  <span className="text-[10.5px] font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-lg">
                    {selectedNode.page_ref}
                  </span>
                )}
              </div>

              <div className="space-y-1.5">
                <h3 className="text-base font-extrabold text-slate-900 leading-snug">
                  {selectedNode.label}
                </h3>
                <p className="text-xs font-medium text-slate-600 leading-relaxed">
                  {selectedNode.summary ||
                    'Explore linked summaries, flashcards, and practice questions for this concept below.'}
                </p>
              </div>

              {selectedNode.tier === 'branch' && selectedNode.leafCount > 0 && (
                <button
                  type="button"
                  onClick={() => toggleBranch(selectedNode.id)}
                  className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:border-cyan-300 hover:text-cyan-800 px-3 py-2 rounded-xl transition-colors cursor-pointer"
                >
                  {selectedNode.collapsed ? (
                    <>
                      <ChevronRight size={13} />
                      <span>Expand {selectedNode.leafCount} Sub-concepts</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown size={13} />
                      <span>Collapse {selectedNode.leafCount} Sub-concepts</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* 1-CLICK JUMP LINKS */}
            <div className="pt-4 border-t border-slate-200/80 space-y-2">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-400">
                Jump &amp; Filter by Topic
              </p>
              <button
                type="button"
                onClick={() => onJumpToTopic?.('summary', selectedNode.label)}
                className="w-full flex items-center justify-between gap-2 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <FileText size={13} /> Filter Notes
                </span>
                <ChevronRight size={13} />
              </button>
              <button
                type="button"
                onClick={() => onJumpToTopic?.('flashcards', selectedNode.label)}
                className="w-full flex items-center justify-between gap-2 text-xs font-bold text-purple-800 bg-purple-50 hover:bg-purple-100 border border-purple-200 px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <HelpCircle size={13} /> Drill Flashcards
                </span>
                <ChevronRight size={13} />
              </button>
              <button
                type="button"
                onClick={() => onJumpToTopic?.('quiz', selectedNode.label)}
                className="w-full flex items-center justify-between gap-2 text-xs font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-3.5 py-2.5 rounded-xl transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <ClipboardCheck size={13} /> Practice Quiz
                </span>
                <ChevronRight size={13} />
              </button>
              <button
                type="button"
                onClick={() => onJumpToTopic?.('glossary', selectedNode.label)}
                className="w-full flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 px-3.5 py-2 rounded-xl transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <BookOpen size={13} /> Check Glossary
                </span>
                <ChevronRight size={13} />
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
