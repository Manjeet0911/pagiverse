export const NODE_DIMS = {
  root: { width: 228, height: 76 },
  branch: { width: 224, height: 66 },
  leaf: { width: 232, height: 56 },
};

export const COL_X = {
  root: 36,
  branch: 332,
  leaf: 632,
};

const LEAF_GAP_Y = 16;
const BRANCH_GAP_Y = 28;
const PADDING_X = 40;
const PADDING_Y = 36;

export const BRANCH_PALETTES = [
  {
    name: 'emerald',
    stroke: '#10b981',
    fill: '#ecfdf5',
    border: '#6ee7b7',
    text: '#065f46',
    subtext: '#047857',
    leafFill: '#ffffff',
    leafBorder: '#a7f3d0',
  },
  {
    name: 'sky',
    stroke: '#0ea5e9',
    fill: '#f0f9ff',
    border: '#7dd3fc',
    text: '#075985',
    subtext: '#0369a1',
    leafFill: '#ffffff',
    leafBorder: '#bae6fd',
  },
  {
    name: 'violet',
    stroke: '#8b5cf6',
    fill: '#f5f3ff',
    border: '#c4b5fd',
    text: '#5b21b6',
    subtext: '#6d28d9',
    leafFill: '#ffffff',
    leafBorder: '#ddd6fe',
  },
  {
    name: 'amber',
    stroke: '#f59e0b',
    fill: '#fffbeb',
    border: '#fcd34d',
    text: '#92400e',
    subtext: '#b45309',
    leafFill: '#ffffff',
    leafBorder: '#fde68a',
  },
  {
    name: 'rose',
    stroke: '#f43f5e',
    fill: '#fff1f2',
    border: '#fda4af',
    text: '#9f1239',
    subtext: '#be123c',
    leafFill: '#ffffff',
    leafBorder: '#fecdd3',
  },
  {
    name: 'teal',
    stroke: '#14b8a6',
    fill: '#f0fdfa',
    border: '#5eead4',
    text: '#115e59',
    subtext: '#0f766e',
    leafFill: '#ffffff',
    leafBorder: '#99f6e4',
  },
];

function buildBezierPath(x1, y1, x2, y2) {
  const dx = Math.max(36, (x2 - x1) * 0.5);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

/**
 * Counts all nodes (root + branches + leaves) in a mind map regardless of collapse state.
 */
export function countMindMapNodes(mindMap) {
  if (!mindMap || !mindMap.label) return 0;
  let total = 1;
  const branches = Array.isArray(mindMap.branches) ? mindMap.branches : [];
  for (const branch of branches) {
    total += 1;
    if (Array.isArray(branch?.leaves)) {
      total += branch.leaves.length;
    }
  }
  return total;
}

/**
 * Computes deterministic, non-overlapping left-to-right tree layout coordinates
 * for a bounded 3-level mind map (root -> branches -> leaves).
 */
export function layoutMindMapTree(mindMap, collapsedBranchIds = new Set()) {
  if (!mindMap || !mindMap.label) {
    return {
      nodes: [],
      edges: [],
      width: 0,
      height: 0,
      totalNodeCount: 0,
      branchIds: [],
    };
  }

  const collapsedSet =
    collapsedBranchIds instanceof Set
      ? collapsedBranchIds
      : new Set(Array.isArray(collapsedBranchIds) ? collapsedBranchIds : []);

  const rootId = mindMap.id || 'root';
  const rawBranches = Array.isArray(mindMap.branches) ? mindMap.branches : [];
  const branchNodes = [];
  const leafNodes = [];
  const branchToLeafEdges = [];
  const branchIds = [];

  let cursorY = PADDING_Y;
  let maxBottom = PADDING_Y + NODE_DIMS.root.height;
  let hasVisibleLeaves = false;

  rawBranches.forEach((branch, bIdx) => {
    const branchId = branch?.id || `b-${bIdx}`;
    branchIds.push(branchId);
    const colorIndex = bIdx % BRANCH_PALETTES.length;
    const rawLeaves = Array.isArray(branch?.leaves) ? branch.leaves : [];
    const collapsed = collapsedSet.has(branchId);
    const visibleLeaves = collapsed ? [] : rawLeaves;

    const leafStackHeight =
      visibleLeaves.length > 0
        ? visibleLeaves.length * NODE_DIMS.leaf.height +
          (visibleLeaves.length - 1) * LEAF_GAP_Y
        : 0;
    const clusterHeight = Math.max(NODE_DIMS.branch.height, leafStackHeight);

    const branchY = cursorY + (clusterHeight - NODE_DIMS.branch.height) / 2;
    const branchNode = {
      id: branchId,
      tier: 'branch',
      label: String(branch?.label || `Topic ${bIdx + 1}`),
      summary: String(branch?.summary || ''),
      page_ref: String(branch?.page_ref || ''),
      x: COL_X.branch,
      y: Math.round(branchY),
      width: NODE_DIMS.branch.width,
      height: NODE_DIMS.branch.height,
      colorIndex,
      leafCount: rawLeaves.length,
      collapsed,
      parentId: rootId,
    };
    branchNodes.push(branchNode);

    if (visibleLeaves.length > 0) {
      hasVisibleLeaves = true;
      const leafStartY = cursorY + (clusterHeight - leafStackHeight) / 2;
      visibleLeaves.forEach((leaf, lIdx) => {
        const leafId = leaf?.id || `${branchId}-l-${lIdx}`;
        const leafY = Math.round(leafStartY + lIdx * (NODE_DIMS.leaf.height + LEAF_GAP_Y));
        const leafNode = {
          id: leafId,
          tier: 'leaf',
          label: String(leaf?.label || `Concept ${lIdx + 1}`),
          summary: String(leaf?.summary || ''),
          page_ref: String(leaf?.page_ref || ''),
          x: COL_X.leaf,
          y: leafY,
          width: NODE_DIMS.leaf.width,
          height: NODE_DIMS.leaf.height,
          colorIndex,
          leafCount: 0,
          collapsed: false,
          parentId: branchId,
        };
        leafNodes.push(leafNode);

        branchToLeafEdges.push({
          id: `${branchId}->${leafId}`,
          from: branchId,
          to: leafId,
          colorIndex,
          path: buildBezierPath(
            branchNode.x + branchNode.width,
            branchNode.y + branchNode.height / 2,
            leafNode.x,
            leafNode.y + leafNode.height / 2,
          ),
        });
      });
    }

    maxBottom = Math.max(maxBottom, cursorY + clusterHeight);
    cursorY += clusterHeight + BRANCH_GAP_Y;
  });

  const rootCenterY =
    branchNodes.length > 0
      ? (branchNodes[0].y +
          branchNodes[branchNodes.length - 1].y +
          NODE_DIMS.branch.height) /
        2
      : PADDING_Y + NODE_DIMS.root.height / 2;

  const rootY = Math.max(PADDING_Y, Math.round(rootCenterY - NODE_DIMS.root.height / 2));
  maxBottom = Math.max(maxBottom, rootY + NODE_DIMS.root.height);

  const rootNode = {
    id: rootId,
    tier: 'root',
    label: String(mindMap.label),
    summary: String(mindMap.summary || ''),
    page_ref: String(mindMap.page_ref || ''),
    x: COL_X.root,
    y: rootY,
    width: NODE_DIMS.root.width,
    height: NODE_DIMS.root.height,
    colorIndex: 0,
    leafCount: branchNodes.length,
    collapsed: false,
    parentId: null,
  };

  const rootToBranchEdges = branchNodes.map((bNode) => ({
    id: `${rootId}->${bNode.id}`,
    from: rootId,
    to: bNode.id,
    colorIndex: bNode.colorIndex,
    path: buildBezierPath(
      rootNode.x + rootNode.width,
      rootNode.y + rootNode.height / 2,
      bNode.x,
      bNode.y + bNode.height / 2,
    ),
  }));

  const width = hasVisibleLeaves
    ? COL_X.leaf + NODE_DIMS.leaf.width + PADDING_X
    : branchNodes.length > 0
      ? COL_X.branch + NODE_DIMS.branch.width + PADDING_X
      : COL_X.root + NODE_DIMS.root.width + PADDING_X;

  const height = Math.max(240, Math.round(maxBottom + PADDING_Y));

  return {
    nodes: [rootNode, ...branchNodes, ...leafNodes],
    edges: [...rootToBranchEdges, ...branchToLeafEdges],
    width,
    height,
    totalNodeCount: countMindMapNodes(mindMap),
    branchIds,
  };
}

function sanitizeMermaidLabel(text) {
  return String(text || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[()[\]{}`"<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Serializes a 3-level mind map into a clean Mermaid mindmap fenced block.
 */
export function buildMermaidMindMap(mindMap) {
  if (!mindMap || !mindMap.label) return '';
  const rootLabel = sanitizeMermaidLabel(mindMap.label) || 'Study Map';
  const lines = ['```mermaid', 'mindmap', `  root((${rootLabel}))`];

  const branches = Array.isArray(mindMap.branches) ? mindMap.branches : [];
  for (const branch of branches) {
    const bLabel = sanitizeMermaidLabel(branch?.label);
    if (!bLabel) continue;
    lines.push(`    ${bLabel}`);
    const leaves = Array.isArray(branch?.leaves) ? branch.leaves : [];
    for (const leaf of leaves) {
      const lLabel = sanitizeMermaidLabel(leaf?.label);
      if (lLabel) {
        lines.push(`      ${lLabel}`);
      }
    }
  }

  lines.push('```');
  return lines.join('\n');
}

function escapeXml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapSvgText(label, maxCharsPerLine = 26, maxLines = 2) {
  const words = String(label || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 1)}…` : word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length + 2) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length >= maxCharsPerLine ? `${last.slice(0, maxCharsPerLine - 1)}…` : `${last}…`;
  }
  return lines;
}

/**
 * Generates a self-contained, crisp SVG string representing the current mind map layout.
 */
export function buildMindMapSvgString(mindMap, collapsedBranchIds = new Set()) {
  const layout = layoutMindMapTree(mindMap, collapsedBranchIds);
  if (layout.nodes.length === 0) return '';

  const edgesMarkup = layout.edges
    .map((edge) => {
      const pal = BRANCH_PALETTES[edge.colorIndex % BRANCH_PALETTES.length];
      return `<path d="${edge.path}" fill="none" stroke="${pal.stroke}" stroke-opacity="0.55" stroke-width="2.2" stroke-linecap="round" />`;
    })
    .join('\n    ');

  const nodesMarkup = layout.nodes
    .map((node) => {
      const pal = BRANCH_PALETTES[node.colorIndex % BRANCH_PALETTES.length];
      const isRoot = node.tier === 'root';
      const isBranch = node.tier === 'branch';

      const fill = isRoot ? '#0f172a' : isBranch ? pal.fill : pal.leafFill;
      const stroke = isRoot ? '#10b981' : isBranch ? pal.border : pal.leafBorder;
      const strokeWidth = isRoot ? 2.4 : isBranch ? 1.8 : 1.4;
      const textColor = isRoot ? '#ffffff' : isBranch ? pal.text : '#1e293b';
      const fontSize = isRoot ? 13 : isBranch ? 12 : 11.5;
      const fontWeight = isRoot ? 800 : isBranch ? 700 : 600;

      const lines = wrapSvgText(node.label, isRoot ? 24 : 26, 2);
      const lineHeight = fontSize + 4;
      const hasMeta = Boolean(node.page_ref || (isBranch && node.collapsed && node.leafCount > 0));
      const textBlockHeight = lines.length * lineHeight;
      const startY =
        node.y +
        (node.height - textBlockHeight - (hasMeta ? 12 : 0)) / 2 +
        fontSize -
        1;

      const textSpans = lines
        .map(
          (line, idx) =>
            `<text x="${node.x + 14}" y="${Math.round(startY + idx * lineHeight)}" fill="${textColor}" font-size="${fontSize}" font-weight="${fontWeight}" font-family="system-ui, -apple-system, sans-serif">${escapeXml(line)}</text>`,
        )
        .join('');

      const metaLabel = isBranch && node.collapsed && node.leafCount > 0
        ? `+${node.leafCount} collapsed`
        : node.page_ref;
      const metaMarkup = metaLabel
        ? `<text x="${node.x + 14}" y="${node.y + node.height - 10}" fill="${isRoot ? '#6ee7b7' : '#64748b'}" font-size="9.5" font-weight="600" font-family="system-ui, -apple-system, sans-serif">${escapeXml(metaLabel)}</text>`
        : '';

      return `<g>
      <rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" rx="14" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />
      ${textSpans}
      ${metaMarkup}
    </g>`;
    })
    .join('\n    ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">
  <rect width="100%" height="100%" fill="#f8fafc" />
  <g>
    ${edgesMarkup}
  </g>
  <g>
    ${nodesMarkup}
  </g>
</svg>`;
}

/**
 * Downloads the rendered mind map as an .svg file without using popup windows.
 */
export function exportMindMapSvg(mindMap, collapsedBranchIds, sourceFilename = 'pagiverse-mindmap') {
  const svg = buildMindMapSvgString(mindMap, collapsedBranchIds);
  if (!svg) return;
  const baseName = String(sourceFilename || 'pagiverse-mindmap')
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_');
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${baseName}_mindmap.svg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
