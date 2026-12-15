import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMermaidMindMap,
  buildMindMapSvgString,
  countMindMapNodes,
  layoutMindMapTree,
} from './mindMapLayout.js';
import {
  detectDomainHeaders,
  filterAnalyticsByQuery,
  formatFullStudyKitMarkdown,
  formatSectionAsMarkdown,
} from './analytics.js';
import { SAMPLE_STUDY_KITS } from '../data/sampleStudyKits.js';
import { resolveApiBaseUrl } from '../hooks/useDocumentPipeline.js';

const sampleAnalytics = SAMPLE_STUDY_KITS[0].analytics;

test('resolveApiBaseUrl supports same-origin /api and configured VITE_API_URL origins', () => {
  assert.equal(resolveApiBaseUrl(''), '/api');
  assert.equal(resolveApiBaseUrl(undefined), '/api');
  assert.equal(
    resolveApiBaseUrl('https://pagiverse-1.onrender.com'),
    'https://pagiverse-1.onrender.com/api',
  );
  assert.equal(
    resolveApiBaseUrl('https://pagiverse-1.onrender.com/'),
    'https://pagiverse-1.onrender.com/api',
  );
  assert.equal(
    resolveApiBaseUrl('https://pagiverse-1.onrender.com/api/'),
    'https://pagiverse-1.onrender.com/api',
  );
});

test('layoutMindMapTree computes deterministic non-overlapping coordinates and honors collapsed branches', () => {
  const expanded = layoutMindMapTree(sampleAnalytics.mind_map);
  assert.ok(expanded.nodes.length > 5);
  assert.equal(expanded.totalNodeCount, countMindMapNodes(sampleAnalytics.mind_map));
  assert.equal(expanded.edges.length, expanded.nodes.length - 1);

  // Verify zero bounding-box overlaps among all visible nodes
  for (let i = 0; i < expanded.nodes.length; i++) {
    for (let j = i + 1; j < expanded.nodes.length; j++) {
      const a = expanded.nodes[i];
      const b = expanded.nodes[j];
      const overlapsX = a.x < b.x + b.width && a.x + a.width > b.x;
      const overlapsY = a.y < b.y + b.height && a.y + a.height > b.y;
      assert.equal(
        overlapsX && overlapsY,
        false,
        `Nodes ${a.id} and ${b.id} should never overlap`,
      );
    }
  }

  const firstBranchId = expanded.branchIds[0];
  const collapsed = layoutMindMapTree(sampleAnalytics.mind_map, new Set([firstBranchId]));
  assert.ok(
    collapsed.nodes.length < expanded.nodes.length,
    'Collapsing a branch with leaves should reduce visible node count',
  );
  assert.equal(
    collapsed.nodes.some((n) => n.parentId === firstBranchId),
    false,
    'Leaves of collapsed branch must not appear in layout nodes',
  );
});

test('buildMermaidMindMap and buildMindMapSvgString produce valid export strings', () => {
  const mermaid = buildMermaidMindMap(sampleAnalytics.mind_map);
  assert.ok(mermaid.startsWith('```mermaid\nmindmap\n'));
  assert.ok(mermaid.includes('root(('));
  assert.ok(mermaid.endsWith('```'));

  const svg = buildMindMapSvgString(sampleAnalytics.mind_map);
  assert.ok(svg.includes('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes('<path d="M '));
  assert.ok(svg.includes('<rect '));
  assert.ok(svg.includes('</svg>'));
});

test('filterAnalyticsByQuery filters mind_map and glossary accurately', () => {
  const filtered = filterAnalyticsByQuery(sampleAnalytics, 'Master Theorem');
  assert.ok(filtered.mind_map);
  assert.ok(filtered.mind_map.branches.length >= 1);
  assert.ok(
    filtered.glossary.some((item) => item.term.toLowerCase().includes('master theorem')),
  );

  const noMatch = filterAnalyticsByQuery(sampleAnalytics, 'zzzz_nonexistent_token_999');
  assert.equal(noMatch.mind_map, null);
  assert.equal(noMatch.glossary.length, 0);
});

test('formatSectionAsMarkdown and formatFullStudyKitMarkdown serialize mind_map and glossary', () => {
  const headers = detectDomainHeaders(sampleAnalytics);
  const unfiltered = filterAnalyticsByQuery(sampleAnalytics, '');

  const mindMapMd = formatSectionAsMarkdown('mind_map', unfiltered, headers, 'algorithms.pdf');
  assert.ok(mindMapMd.includes('```mermaid'));
  assert.ok(mindMapMd.includes('## Interactive Mind Map'));

  const glossaryMd = formatSectionAsMarkdown('glossary', unfiltered, headers, 'algorithms.pdf');
  assert.ok(glossaryMd.includes('## Glossary & Key Formulas'));
  assert.ok(glossaryMd.includes('Master Theorem'));

  const fullMd = formatFullStudyKitMarkdown(sampleAnalytics, headers, 'algorithms.pdf');
  assert.ok(fullMd.includes('## Page Summaries'));
  assert.ok(fullMd.includes('## Interactive Mind Map'));
  assert.ok(fullMd.includes('## Glossary & Key Formulas'));
  assert.ok(fullMd.includes('## Practice Quiz'));
});
