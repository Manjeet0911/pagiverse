const MAX_SCAN_BYTES = 4 * 1024 * 1024; // Inspect up to 4 MB for fast client-side page estimation
const MULTIMODAL_LIMIT_BYTES = 20 * 1024 * 1024;

export function formatFileSize(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${Math.max(0, Math.round(num))} B`;
  if (num < 1024 * 1024) return `${Math.max(1, Math.round(num / 1024))} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function estimateAnalysisTime(pageCount, byteSize) {
  const pages = Math.max(1, Number(pageCount) || 1);
  const mb = (Number(byteSize) || 0) / (1024 * 1024);
  if (pages <= 6 && mb <= 2) return '~10–15s';
  if (pages <= 20 && mb <= 6) return '~15–30s';
  if (pages <= 50 && mb <= 15) return '~30–50s';
  return '~50–90s';
}

/**
 * Pure synchronous PDF byte inspector for client-side pre-flight checks.
 * Validates the %PDF- magic header and estimates page count via /Type /Page markers.
 */
export function inspectPdfBytes(bytes, filename = 'document.pdf', totalByteSize = null) {
  const size = typeof totalByteSize === 'number' ? totalByteSize : bytes?.length || 0;
  const sizeLabel = formatFileSize(size);

  if (!bytes || bytes.length < 5) {
    return {
      valid: false,
      reason: 'File is empty or truncated and cannot be parsed as a PDF.',
      filename,
      size,
      sizeLabel,
      pageCount: 0,
      estimatedTime: null,
      exceedsMultimodalLimit: false,
    };
  }

  const hasPdfMagic =
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d; // -

  if (!hasPdfMagic) {
    return {
      valid: false,
      reason: 'Invalid PDF signature (%PDF- header missing). Please select a genuine PDF file.',
      filename,
      size,
      sizeLabel,
      pageCount: 0,
      estimatedTime: null,
      exceedsMultimodalLimit: false,
    };
  }

  // Decode scanned window as Latin-1 so binary streams never throw decoding errors
  let ascii = '';
  const limit = Math.min(bytes.length, MAX_SCAN_BYTES);
  const chunkSize = 0x8000;
  for (let i = 0; i < limit; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, limit));
    ascii += String.fromCharCode(...slice);
  }

  // Count PDF page dictionary entries while excluding /Type /Pages parent nodes
  const pageMatches = ascii.match(/\/Type\s*\/Page\b(?!s)/g);
  let estimatedPages = pageMatches ? pageMatches.length : 0;

  // Fallback: inspect /Count N inside /Type /Pages if compressed object streams hid /Type /Page
  if (estimatedPages === 0) {
    const countMatches = [...ascii.matchAll(/\/Count\s+(\d{1,4})\b/g)].map((m) => Number(m[1]));
    if (countMatches.length > 0) {
      estimatedPages = Math.max(...countMatches);
    }
  }

  // Scale estimate modestly if file exceeded MAX_SCAN_BYTES
  if (size > MAX_SCAN_BYTES && estimatedPages > 0) {
    estimatedPages = Math.max(estimatedPages, Math.round((estimatedPages * size) / MAX_SCAN_BYTES));
  }

  const pageCount = Math.max(1, estimatedPages);
  const estimatedTime = estimateAnalysisTime(pageCount, size);
  const exceedsMultimodalLimit = size > MULTIMODAL_LIMIT_BYTES;

  return {
    valid: true,
    reason: '',
    filename,
    size,
    sizeLabel,
    pageCount,
    estimatedTime,
    exceedsMultimodalLimit,
  };
}

/**
 * Browser File wrapper that reads only the inspection window (up to 4 MB)
 * for instant client-side PDF validation & metadata preview.
 */
export async function inspectPdfFile(file) {
  if (!file) {
    return {
      valid: false,
      reason: 'No file selected.',
      filename: '',
      size: 0,
      sizeLabel: '0 B',
      pageCount: 0,
      estimatedTime: null,
      exceedsMultimodalLimit: false,
    };
  }

  const looksLikePdf =
    file.type === 'application/pdf' ||
    String(file.name || '').toLowerCase().endsWith('.pdf');

  if (!looksLikePdf) {
    return {
      valid: false,
      reason: 'Only PDF documents (.pdf) are supported.',
      filename: file.name || '',
      size: file.size || 0,
      sizeLabel: formatFileSize(file.size || 0),
      pageCount: 0,
      estimatedTime: null,
      exceedsMultimodalLimit: false,
    };
  }

  try {
    const slice = file.slice(0, Math.min(file.size, MAX_SCAN_BYTES));
    const buffer = await slice.arrayBuffer();
    return inspectPdfBytes(new Uint8Array(buffer), file.name, file.size);
  } catch {
    return {
      valid: false,
      reason: 'Could not read this file in the browser. Please try selecting it again.',
      filename: file.name || '',
      size: file.size || 0,
      sizeLabel: formatFileSize(file.size || 0),
      pageCount: 0,
      estimatedTime: null,
      exceedsMultimodalLimit: false,
    };
  }
}
