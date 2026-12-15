import { jsPDF } from 'jspdf';
import { buildMermaidMindMap } from './mindMapLayout.js';

export const HISTORY_STORAGE_KEY = 'pagiverse_tabbed_private_history';
export const MAX_ARCHIVE_ITEMS = 15;

/**
 * Parses page-delimited markdown summary text into ordered page insight groups.
 */
export function buildSummaryMap(summaryText) {
  if (!summaryText) return {};
  const rawLines = summaryText.split('\n');
  const pageMap = {};
  let currentKey = 'PAGE 01 INSIGHTS';
  let pageCount = 1;
  let hasKeysFound = false;

  rawLines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    const lower = trimmed.toLowerCase();
    if (lower.startsWith('page') || lower.startsWith('### page') || lower.startsWith('## page')) {
      const match = trimmed.match(/\d+/);
      const pageNum = match ? String(match[0]).padStart(2, '0') : String(pageCount++).padStart(2, '0');
      currentKey = `PAGE ${pageNum} INSIGHTS`;
      hasKeysFound = true;
      if (!pageMap[currentKey]) pageMap[currentKey] = [];
    } else {
      if (!pageMap[currentKey]) pageMap[currentKey] = [];
      const sanitizedLine = trimmed.replace(/^[*\-+•]\s*/, '').trim();
      if (sanitizedLine) {
        pageMap[currentKey].push(sanitizedLine);
      }
    }
  });

  if (!hasKeysFound && rawLines.length > 0) {
    const fallbackKey = 'PAGE 01 INSIGHTS';
    pageMap[fallbackKey] = [];
    rawLines.forEach((line) => {
      const cleaned = line.trim().replace(/^[*\-+•]\s*/, '').trim();
      if (cleaned) pageMap[fallbackKey].push(cleaned);
    });
  }

  return pageMap;
}

/**
 * Detects the academic subject domain from extracted content to adapt Tab 3 & Tab 4 headers.
 */
export function detectDomainHeaders(data) {
  if (!data) {
    return {
      tab3Title: 'Timeline & Chronology',
      tab3Sub: 'Date historical structures',
      tab4Title: 'Quotes, Laws & Acts',
      tab4Sub: 'Verbatim high weightage indices',
    };
  }

  const joinedContent = [
    data.summary || '',
    Array.isArray(data.key_points) ? data.key_points.join(' ') : '',
    Array.isArray(data.cheat_sheet) ? data.cheat_sheet.join(' ') : '',
  ].join(' ').toLowerCase();

  if (
    joinedContent.includes('algorithm') ||
    joinedContent.includes('complexity') ||
    joinedContent.includes('sorting') ||
    joinedContent.includes('big-o') ||
    joinedContent.includes('daa') ||
    joinedContent.includes('tree')
  ) {
    return {
      tab3Title: 'Model & Algorithm Evolution',
      tab3Sub: 'Algorithmic execution sequences',
      tab4Title: 'Complexity Rules & Logic',
      tab4Sub: 'Time/space complexity metrics',
    };
  }

  if (
    joinedContent.includes('theorem') ||
    joinedContent.includes('proof') ||
    joinedContent.includes('induction') ||
    joinedContent.includes('discrete') ||
    joinedContent.includes('math')
  ) {
    return {
      tab3Title: 'Sequential Steps & Proofs',
      tab3Sub: 'Logical structure proofs sequences',
      tab4Title: 'Axioms, Theorems & Corollaries',
      tab4Sub: 'Core properties structural formulas',
    };
  }

  if (
    joinedContent.includes('kernel') ||
    joinedContent.includes('scheduling') ||
    joinedContent.includes('operating') ||
    joinedContent.includes('protocol') ||
    joinedContent.includes('memory') ||
    joinedContent.includes('process')
  ) {
    return {
      tab3Title: 'System State Chronology',
      tab3Sub: 'CPU process scheduling timelines',
      tab4Title: 'Standards, Protocols & Limits',
      tab4Sub: 'RFC standards and system deadlocks',
    };
  }

  return {
    tab3Title: 'Timeline & Chronology',
    tab3Sub: 'Date historical structures',
    tab4Title: 'Quotes, Laws & Acts',
    tab4Sub: 'Verbatim high weightage indices',
  };
}

/**
 * Safely persists analysis archive to localStorage with LRU capping and
 * automatic oldest-item eviction if QuotaExceededError occurs.
 */
export function saveHistoryWithQuotaProtection(
  items,
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  maxItems = MAX_ARCHIVE_ITEMS,
) {
  const capped = Array.isArray(items) ? items.slice(0, Math.max(1, maxItems)) : [];
  if (!storage) return capped;

  let candidate = [...capped];
  while (candidate.length > 0) {
    try {
      storage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(candidate));
      return candidate;
    } catch {
      // QuotaExceededError — evict oldest item and retry
      candidate = candidate.slice(0, -1);
    }
  }

  try {
    storage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return [];
}

/**
 * Filters all analytics sections by a case-insensitive search query.
 */
export function filterAnalyticsByQuery(data, query) {
  if (!data) return null;
  const normalizedQuery = String(query || '').trim().toLowerCase();
  const fullSummaryMap = buildSummaryMap(data.summary);
  const baseCheatSheet =
    Array.isArray(data.cheat_sheet) && data.cheat_sheet.length > 0
      ? data.cheat_sheet
      : Array.isArray(data.key_points)
        ? data.key_points.slice(0, 10)
        : [];

  const basePracticeQuestions = Array.isArray(data.practice_questions)
    ? data.practice_questions
    : [];
  const baseGlossary = Array.isArray(data.glossary) ? data.glossary : [];
  const baseMindMap =
    data.mind_map && typeof data.mind_map === 'object' && data.mind_map.label
      ? data.mind_map
      : null;

  if (!normalizedQuery) {
    return {
      summaryMap: fullSummaryMap,
      key_points: Array.isArray(data.key_points) ? data.key_points : [],
      timeline_dates: Array.isArray(data.timeline_dates) ? data.timeline_dates : [],
      historians_quotes: Array.isArray(data.historians_quotes) ? data.historians_quotes : [],
      cheat_sheet: baseCheatSheet,
      flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
      practice_questions: basePracticeQuestions,
      mind_map: baseMindMap,
      glossary: baseGlossary,
    };
  }

  const filteredSummaryMap = {};
  for (const [header, bullets] of Object.entries(fullSummaryMap)) {
    const headerMatches = header.toLowerCase().includes(normalizedQuery);
    const matchingBullets = headerMatches
      ? bullets
      : bullets.filter((line) => line.toLowerCase().includes(normalizedQuery));
    if (matchingBullets.length > 0) {
      filteredSummaryMap[header] = matchingBullets;
    }
  }

  const matchesText = (str) => String(str || '').toLowerCase().includes(normalizedQuery);

  let filteredMindMap = null;
  if (baseMindMap) {
    const rootMatches =
      matchesText(baseMindMap.label) || matchesText(baseMindMap.summary);
    const filteredBranches = (Array.isArray(baseMindMap.branches) ? baseMindMap.branches : [])
      .map((branch) => {
        const branchMatches =
          matchesText(branch?.label) ||
          matchesText(branch?.summary) ||
          matchesText(branch?.page_ref);
        const leaves = Array.isArray(branch?.leaves) ? branch.leaves : [];
        if (branchMatches) {
          return { ...branch, leaves };
        }
        const matchingLeaves = leaves.filter(
          (leaf) =>
            matchesText(leaf?.label) ||
            matchesText(leaf?.summary) ||
            matchesText(leaf?.page_ref),
        );
        if (matchingLeaves.length > 0) {
          return { ...branch, leaves: matchingLeaves };
        }
        return null;
      })
      .filter(Boolean);

    if (filteredBranches.length > 0 || rootMatches) {
      filteredMindMap = {
        ...baseMindMap,
        branches: filteredBranches.length > 0 ? filteredBranches : baseMindMap.branches || [],
      };
    }
  }

  return {
    summaryMap: filteredSummaryMap,
    key_points: (Array.isArray(data.key_points) ? data.key_points : []).filter(matchesText),
    timeline_dates: (Array.isArray(data.timeline_dates) ? data.timeline_dates : []).filter(matchesText),
    historians_quotes: (Array.isArray(data.historians_quotes) ? data.historians_quotes : []).filter(matchesText),
    cheat_sheet: baseCheatSheet.filter(matchesText),
    flashcards: (Array.isArray(data.flashcards) ? data.flashcards : []).filter(
      (card) => matchesText(card?.question) || matchesText(card?.answer),
    ),
    practice_questions: basePracticeQuestions.filter(
      (q) =>
        matchesText(q?.question) ||
        matchesText(q?.explanation) ||
        matchesText(q?.difficulty) ||
        (Array.isArray(q?.options) && q.options.some(matchesText)),
    ),
    mind_map: filteredMindMap,
    glossary: baseGlossary.filter(
      (item) =>
        matchesText(item?.term) ||
        matchesText(item?.definition) ||
        matchesText(item?.category) ||
        matchesText(item?.page_ref),
    ),
  };
}

/**
 * Formats an active analytics section into clean, paste-ready Markdown.
 */
export function formatSectionAsMarkdown(tabKey, filteredData, headers, sourceFilename = '') {
  if (!filteredData) return '';
  const titlePrefix = sourceFilename ? `# ${sourceFilename}\n\n` : '';

  switch (tabKey) {
    case 'summary': {
      const blocks = Object.entries(filteredData.summaryMap || {})
        .filter(([, bullets]) => bullets.length > 0)
        .map(([header, bullets]) => `### ${header}\n${bullets.map((b) => `- ${b}`).join('\n')}`);
      return `${titlePrefix}## Page Summaries\n\n${blocks.join('\n\n')}`.trim();
    }
    case 'key_points':
      return `${titlePrefix}## Deep Insights Matrix\n\n${(filteredData.key_points || [])
        .map((item, idx) => `${idx + 1}. ${item}`)
        .join('\n')}`.trim();
    case 'timeline':
      return `${titlePrefix}## ${headers?.tab3Title || 'Timeline & Chronology'}\n\n${(filteredData.timeline_dates || [])
        .map((item) => `- ${item}`)
        .join('\n')}`.trim();
    case 'quotes':
      return `${titlePrefix}## ${headers?.tab4Title || 'Quotes, Laws & Acts'}\n\n${(filteredData.historians_quotes || [])
        .map((item) => `> ${item}`)
        .join('\n\n')}`.trim();
    case 'cheat_sheet':
      return `${titlePrefix}## Exam Cheat-Sheet\n\n${(filteredData.cheat_sheet || [])
        .map((item) => `- ${item}`)
        .join('\n')}`.trim();
    case 'flashcards':
      return `${titlePrefix}## Active Flashcards\n\n${(filteredData.flashcards || [])
        .map((card, idx) => `**Q${idx + 1}:** ${card.question}\n**A:** ${card.answer}`)
        .join('\n\n')}`.trim();
    case 'quiz': {
      const letters = ['A', 'B', 'C', 'D'];
      return `${titlePrefix}## Practice Quiz\n\n${(filteredData.practice_questions || [])
        .map((q, idx) => {
          const opts = (q.options || [])
            .map((opt, oIdx) => `- ${letters[oIdx] || oIdx + 1}. ${opt}`)
            .join('\n');
          const correctLetter = letters[q.correct_index] || 'A';
          const correctText = q.options?.[q.correct_index] || '';
          const diff = q.difficulty ? ` _(${q.difficulty})_` : '';
          return `**Q${idx + 1}:${diff}** ${q.question}\n${opts}\n**Answer:** ${correctLetter}. ${correctText}\n**Explanation:** ${q.explanation}`;
        })
        .join('\n\n')}`.trim();
    }
    case 'mind_map': {
      const mm = filteredData.mind_map;
      if (!mm || !mm.label) return '';
      const mermaidBlock = buildMermaidMindMap(mm);
      const outline = (mm.branches || [])
        .map((branch) => {
          const ref = branch.page_ref ? ` _(${branch.page_ref})_` : '';
          const branchSummary = branch.summary ? ` — ${branch.summary}` : '';
          const leaves = (branch.leaves || [])
            .map((leaf) => {
              const lRef = leaf.page_ref ? ` _(${leaf.page_ref})_` : '';
              const lSummary = leaf.summary ? `: ${leaf.summary}` : '';
              return `  - **${leaf.label}**${lRef}${lSummary}`;
            })
            .join('\n');
          return `- **${branch.label}**${ref}${branchSummary}${leaves ? `\n${leaves}` : ''}`;
        })
        .join('\n');
      return `${titlePrefix}## Interactive Mind Map\n\n${mermaidBlock}${outline ? `\n\n### Concept Breakdown\n${outline}` : ''}`.trim();
    }
    case 'glossary': {
      const items = filteredData.glossary || [];
      if (items.length === 0) return '';
      return `${titlePrefix}## Glossary & Key Formulas\n\n${items
        .map((item) => {
          const metaParts = [item.category, item.page_ref].filter(Boolean);
          const meta = metaParts.length > 0 ? ` _(${metaParts.join(' • ')})_` : '';
          return `- **${item.term}**${meta}: ${item.definition}`;
        })
        .join('\n')}`.trim();
    }
    default:
      return '';
  }
}

/**
 * Compiles the entire study kit into a single Obsidian/Notion-ready Markdown document
 * including a Mermaid mindmap diagram, glossary, notes, flashcards, and quiz.
 */
export function formatFullStudyKitMarkdown(data, headers, sourceFilename = 'Pagiverse Study Kit') {
  if (!data) return '';
  const unfiltered = filterAnalyticsByQuery(data, '');
  const title = sourceFilename ? `# ${sourceFilename}\n\n_Exported from Pagiverse Study Workspace_` : '# Pagiverse Study Kit';
  const sectionOrder = [
    'summary',
    'mind_map',
    'key_points',
    'glossary',
    'timeline',
    'quotes',
    'cheat_sheet',
    'flashcards',
    'quiz',
  ];

  const blocks = sectionOrder
    .map((key) => formatSectionAsMarkdown(key, unfiltered, headers, ''))
    .filter((block) => Boolean(block && block.replace(/^##\s+.+$/m, '').trim()));

  return [title, ...blocks].join('\n\n---\n\n').trim();
}

/**
 * Downloads the complete study kit as a .md file.
 */
export function exportFullStudyKitMarkdown(data, headers, sourceFilename = 'pagiverse-study-kit') {
  const markdown = formatFullStudyKitMarkdown(data, headers, sourceFilename);
  if (!markdown) return;
  const baseName = String(sourceFilename || 'pagiverse-study-kit')
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_');
  triggerBlobDownload(
    new Blob([markdown], { type: 'text/markdown;charset=utf-8' }),
    `${baseName}_study_kit.md`,
  );
}

/**
 * Pure helper calculating live Practice Quiz score and accuracy across a question subset.
 */
export function calculateQuizScore(questions, answersMap) {
  const list = Array.isArray(questions) ? questions : [];
  const answers = answersMap && typeof answersMap === 'object' ? answersMap : {};
  let answered = 0;
  let correct = 0;

  for (const q of list) {
    const key = q.id ?? q.question;
    if (Object.prototype.hasOwnProperty.call(answers, key)) {
      answered++;
      if (answers[key] === q.correct_index) {
        correct++;
      }
    }
  }

  return {
    total: list.length,
    answered,
    correct,
    accuracy: answered > 0 ? Math.round((correct / answered) * 100) : 0,
  };
}

/**
 * Pure Fisher-Yates shuffle returning a new array without mutating input.
 */
export function shuffleArray(items, rng = Math.random) {
  const copy = Array.isArray(items) ? [...items] : [];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Builds an Anki-ready RFC-4180 CSV string with UTF-8 BOM for clean Unicode/Devanagari import.
 */
export function buildAnkiCsvContent(flashcards) {
  const escapeCsvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const rows = (Array.isArray(flashcards) ? flashcards : [])
    .filter((card) => card && card.question && card.answer)
    .map((card) => `${escapeCsvCell(card.question)},${escapeCsvCell(card.answer)}`);
  return `\uFEFF${rows.join('\r\n')}`;
}

function containsDevanagari(text) {
  return /[\u0900-\u097F]/.test(text || '');
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exports flashcards as an Anki-compatible UTF-8 CSV file.
 */
export function exportFlashcardsAnkiCsv(flashcards, sourceFilename = 'pagiverse-flashcards') {
  const baseName = String(sourceFilename || 'pagiverse-flashcards')
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_');
  const csvContent = buildAnkiCsvContent(flashcards);
  triggerBlobDownload(
    new Blob([csvContent], { type: 'text/csv;charset=utf-8' }),
    `${baseName}_anki_flashcards.csv`,
  );
}

/**
 * Compiles and downloads the Pagiverse report directly without popup windows.
 * Uses jsPDF for standard Latin documents and a print-ready HTML dossier for Devanagari scripts.
 */
export function downloadAnalyticsReport(data, headers, sourceFilename = 'pagiverse-report') {
  const baseName = String(sourceFilename || 'pagiverse-report').replace(/\.pdf$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const cheatArr = data.cheat_sheet?.length > 0 ? data.cheat_sheet : data.key_points?.slice(0, 10) || [];
  const summaryBlocks = buildSummaryMap(data.summary);

  const combinedText = [
    data.summary || '',
    ...(Array.isArray(data.key_points) ? data.key_points : []),
    ...(Array.isArray(data.timeline_dates) ? data.timeline_dates : []),
    ...(Array.isArray(data.glossary) ? data.glossary.map((g) => `${g.term} ${g.definition}`) : []),
    data.mind_map?.label || '',
  ].join(' ');

  if (containsDevanagari(combinedText)) {
    const escHtml = (str) =>
      String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const summaryHtml = Object.keys(summaryBlocks)
      .filter((header) => summaryBlocks[header]?.length > 0)
      .map(
        (header) => `
          <div style="margin-bottom:20px;page-break-inside:avoid;">
            <div style="display:inline-block;background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;font-size:11px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;padding:4px 10px;border-radius:8px;margin-bottom:8px;">${escHtml(header)}</div>
            <div style="background:#ffffff;border:1px solid #e2e8f0;border-left:4px solid #10b981;border-radius:12px;padding:16px;">
              <ul style="margin:0;padding-left:18px;color:#0f172a;font-size:14px;line-height:1.7;">
                ${summaryBlocks[header].map((b) => `<li style="margin-bottom:6px;">${escHtml(b)}</li>`).join('')}
              </ul>
            </div>
          </div>`,
      )
      .join('');

    const renderList = (items, bg, border, accent) =>
      Array.isArray(items) && items.length > 0
        ? items
            .map(
              (item, idx) => `
              <div style="background:${bg};border:1px solid ${border};border-left:4px solid ${accent};border-radius:10px;padding:14px;margin-bottom:10px;page-break-inside:avoid;">
                <p style="margin:0;font-size:14px;line-height:1.6;color:#0f172a;"><strong>${String(idx + 1).padStart(2, '0')}.</strong> ${escHtml(item)}</p>
              </div>`,
            )
            .join('')
        : '';

    const flashcardsHtml = Array.isArray(data.flashcards)
      ? data.flashcards
          .map(
            (card, idx) => `
            <div style="display:flex;gap:12px;margin-bottom:12px;page-break-inside:avoid;">
              <div style="flex:1;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:12px;">
                <strong style="font-size:11px;color:#64748b;">Q${String(idx + 1).padStart(2, '0')}</strong>
                <p style="margin:4px 0 0;font-size:13px;">${escHtml(card.question)}</p>
              </div>
              <div style="flex:1;background:#faf5ff;border:1px solid #e9d5ff;border-radius:10px;padding:12px;">
                <strong style="font-size:11px;color:#7c3aed;">ANSWER</strong>
                <p style="margin:4px 0 0;font-size:13px;">${escHtml(card.answer)}</p>
              </div>
            </div>`,
          )
          .join('')
      : '';

    const quizHtml = Array.isArray(data.practice_questions)
      ? data.practice_questions
          .map((q, idx) => {
            const letters = ['A', 'B', 'C', 'D'];
            const optsHtml = (q.options || [])
              .map(
                (opt, oIdx) =>
                  `<li style="margin-bottom:4px;${oIdx === q.correct_index ? 'font-weight:700;color:#065f46;' : ''}">${letters[oIdx] || oIdx + 1}. ${escHtml(opt)}</li>`,
              )
              .join('');
            return `
            <div style="background:#f0fdfa;border:1px solid #ccfbf1;border-left:4px solid #0d9488;border-radius:10px;padding:14px;margin-bottom:12px;page-break-inside:avoid;">
              <p style="margin:0 0 8px;font-size:14px;font-weight:700;color:#0f172a;">Q${String(idx + 1).padStart(2, '0')} (${escHtml(q.difficulty || 'medium')}): ${escHtml(q.question)}</p>
              <ul style="margin:0 0 8px;padding-left:18px;font-size:13px;list-style:none;">${optsHtml}</ul>
              <p style="margin:0;font-size:12.5px;color:#334155;"><strong>Explanation:</strong> ${escHtml(q.explanation)}</p>
            </div>`;
          })
          .join('')
      : '';

    const mindMapHtml =
      data.mind_map && Array.isArray(data.mind_map.branches) && data.mind_map.branches.length > 0
        ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #06b6d4;border-radius:12px;padding:16px;margin-bottom:14px;">
            <p style="margin:0 0 10px;font-size:15px;font-weight:800;color:#0f172a;">${escHtml(data.mind_map.label)}</p>
            ${data.mind_map.branches
              .map(
                (branch) => `
              <div style="margin-bottom:10px;page-break-inside:avoid;">
                <p style="margin:0 0 4px;font-size:13.5px;font-weight:700;color:#0e7490;">• ${escHtml(branch.label)}${branch.page_ref ? ` (${escHtml(branch.page_ref)})` : ''}</p>
                ${branch.summary ? `<p style="margin:0 0 4px 14px;font-size:12.5px;color:#475569;">${escHtml(branch.summary)}</p>` : ''}
                ${
                  Array.isArray(branch.leaves) && branch.leaves.length > 0
                    ? `<ul style="margin:0 0 0 16px;padding-left:14px;font-size:12.5px;color:#334155;">${branch.leaves
                        .map((leaf) => `<li><strong>${escHtml(leaf.label)}</strong>${leaf.summary ? `: ${escHtml(leaf.summary)}` : ''}</li>`)
                        .join('')}</ul>`
                    : ''
                }
              </div>`,
              )
              .join('')}
          </div>`
        : '';

    const glossaryHtml = Array.isArray(data.glossary) && data.glossary.length > 0
      ? data.glossary
          .map(
            (item) => `
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #3b82f6;border-radius:10px;padding:12px;margin-bottom:10px;page-break-inside:avoid;">
              <p style="margin:0 0 4px;font-size:13.5px;font-weight:700;color:#0f172a;">${escHtml(item.term)} <span style="font-size:11px;color:#2563eb;text-transform:uppercase;">[${escHtml(item.category || 'concept')}]</span>${item.page_ref ? ` <span style="font-size:11px;color:#64748b;">(${escHtml(item.page_ref)})</span>` : ''}</p>
              <p style="margin:0;font-size:13px;color:#334155;line-height:1.55;">${escHtml(item.definition)}</p>
            </div>`,
          )
          .join('')
      : '';

    const html = `<!doctype html><html><head><meta charset="utf-8"/><title>Pagiverse Report</title></head><body style="font-family:system-ui,sans-serif;padding:32px;color:#0f172a;max-width:900px;margin:0 auto;">
      <h1 style="margin:0;border-bottom:2px solid #10b981;padding-bottom:12px;">Pagiverse — Full Factual Extraction Dossier</h1>
      ${summaryHtml ? `<h2>Page Summaries</h2>${summaryHtml}` : ''}
      ${mindMapHtml ? `<h2>Concept Mind Map Outline</h2>${mindMapHtml}` : ''}
      ${data.key_points?.length ? `<h2>Deep Insights Matrix</h2>${renderList(data.key_points, '#f0f9ff', '#e0f2fe', '#0284c7')}` : ''}
      ${glossaryHtml ? `<h2>Glossary &amp; Formulas</h2>${glossaryHtml}` : ''}
      ${data.timeline_dates?.length ? `<h2>${escHtml(headers.tab3Title)}</h2>${renderList(data.timeline_dates, '#fffbeb', '#fef3c7', '#d97706')}` : ''}
      ${data.historians_quotes?.length ? `<h2>${escHtml(headers.tab4Title)}</h2>${renderList(data.historians_quotes, '#f5f3ff', '#ede9fe', '#7c3aed')}` : ''}
      ${cheatArr.length ? `<h2>Exam Cheat-Sheet</h2>${renderList(cheatArr, '#fff1f2', '#ffe4e6', '#f43f5e')}` : ''}
      ${flashcardsHtml ? `<h2>Active Flashcards</h2>${flashcardsHtml}` : ''}
      ${quizHtml ? `<h2>Practice Quiz</h2>${quizHtml}` : ''}
    </body></html>`;

    triggerBlobDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), `${baseName}_pagiverse_dossier.html`);
    return 'html';
  }

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let cursorY = 50;

  const ensureSpace = (needed = 24) => {
    if (cursorY + needed > pageHeight - margin) {
      doc.addPage();
      cursorY = 50;
    }
  };

  const addSectionTitle = (title) => {
    ensureSpace(40);
    cursorY += 10;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(title.toUpperCase(), margin, cursorY);
    cursorY += 6;
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(1.5);
    doc.line(margin, cursorY, pageWidth - margin, cursorY);
    cursorY += 16;
  };

  const addParagraph = (text, indent = 0) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    const lines = doc.splitTextToSize(String(text || ''), maxWidth - indent);
    for (const line of lines) {
      ensureSpace(15);
      doc.text(line, margin + indent, cursorY);
      cursorY += 14;
    }
    cursorY += 4;
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42);
  doc.text('Pagiverse', margin, cursorY);
  cursorY += 16;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('FULL FACTUAL EXTRACTION DOSSIER', margin, cursorY);
  cursorY += 20;

  const summaryHeaders = Object.keys(summaryBlocks).filter((h) => summaryBlocks[h]?.length > 0);
  if (summaryHeaders.length > 0) {
    addSectionTitle('Page Summaries');
    for (const header of summaryHeaders) {
      ensureSpace(24);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(6, 95, 70);
      doc.text(header, margin, cursorY);
      cursorY += 14;
      for (const bullet of summaryBlocks[header]) {
        addParagraph(`• ${bullet}`, 8);
      }
      cursorY += 4;
    }
  }

  if (Array.isArray(data.key_points) && data.key_points.length > 0) {
    addSectionTitle('Deep Insights Matrix');
    data.key_points.forEach((item, idx) => {
      addParagraph(`${String(idx + 1).padStart(2, '0')}. ${item}`);
    });
  }

  if (Array.isArray(data.timeline_dates) && data.timeline_dates.length > 0) {
    addSectionTitle(headers.tab3Title || 'Timeline & Chronology');
    data.timeline_dates.forEach((event) => addParagraph(`- ${event}`));
  }

  if (Array.isArray(data.historians_quotes) && data.historians_quotes.length > 0) {
    addSectionTitle(headers.tab4Title || 'Quotes, Laws & Acts');
    data.historians_quotes.forEach((quote) => addParagraph(`"${quote}"`));
  }

  if (cheatArr.length > 0) {
    addSectionTitle('Exam Cheat-Sheet');
    cheatArr.forEach((point) => addParagraph(`- ${point}`));
  }

  if (Array.isArray(data.flashcards) && data.flashcards.length > 0) {
    addSectionTitle('Active Flashcards');
    data.flashcards.forEach((card, idx) => {
      ensureSpace(32);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      const qLines = doc.splitTextToSize(`Q${String(idx + 1).padStart(2, '0')}: ${card.question}`, maxWidth);
      for (const line of qLines) {
        ensureSpace(14);
        doc.text(line, margin, cursorY);
        cursorY += 14;
      }
      addParagraph(`A: ${card.answer}`, 10);
    });
  }

  if (Array.isArray(data.practice_questions) && data.practice_questions.length > 0) {
    const letters = ['A', 'B', 'C', 'D'];
    addSectionTitle('Practice Quiz');
    data.practice_questions.forEach((q, idx) => {
      ensureSpace(48);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      const qLines = doc.splitTextToSize(
        `Q${String(idx + 1).padStart(2, '0')} (${q.difficulty || 'medium'}): ${q.question}`,
        maxWidth,
      );
      for (const line of qLines) {
        ensureSpace(14);
        doc.text(line, margin, cursorY);
        cursorY += 14;
      }
      (q.options || []).forEach((opt, oIdx) => {
        addParagraph(`${letters[oIdx] || oIdx + 1}. ${opt}`, 10);
      });
      const ansLetter = letters[q.correct_index] || 'A';
      addParagraph(`Answer: ${ansLetter} — ${q.explanation}`, 10);
    });
  }

  if (data.mind_map && Array.isArray(data.mind_map.branches) && data.mind_map.branches.length > 0) {
    addSectionTitle('Concept Mind Map Outline');
    addParagraph(`Core Topic: ${data.mind_map.label}`);
    data.mind_map.branches.forEach((branch) => {
      const ref = branch.page_ref ? ` (${branch.page_ref})` : '';
      addParagraph(`• ${branch.label}${ref}${branch.summary ? ` — ${branch.summary}` : ''}`, 6);
      (branch.leaves || []).forEach((leaf) => {
        const lRef = leaf.page_ref ? ` (${leaf.page_ref})` : '';
        addParagraph(`- ${leaf.label}${lRef}${leaf.summary ? `: ${leaf.summary}` : ''}`, 18);
      });
    });
  }

  if (Array.isArray(data.glossary) && data.glossary.length > 0) {
    addSectionTitle('Glossary & Formulas');
    data.glossary.forEach((item) => {
      const meta = [item.category, item.page_ref].filter(Boolean).join(' • ');
      addParagraph(`${item.term}${meta ? ` [${meta}]` : ''}: ${item.definition}`);
    });
  }

  doc.save(`${baseName}_pagiverse_report.pdf`);
  return 'pdf';
}
