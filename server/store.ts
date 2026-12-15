import { EventEmitter } from 'node:events';
import { sanitizeErrorMessage, type AnalyticsPayload } from './pipeline.ts';

export type DocumentStatus = 'processing' | 'completed' | 'failed';
export type PipelineStep = 'extract' | 'chunk' | 'analyze' | 'compile' | 'completed' | 'failed';

export interface DocumentProgressEvent {
  id: string;
  status: DocumentStatus;
  step: PipelineStep;
  stage: string;
  progress: number;
  totalPages?: number;
  processedChunks?: number;
  totalChunks?: number;
  mode?: 'text' | 'multimodal';
  error?: string;
}

export interface DocumentRecord extends DocumentProgressEvent {
  filename: string;
  user_id: number;
  created_at: string;
}

const MAX_STORED_DOCUMENTS = 100;
const DOCUMENT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

const documents = new Map<string, DocumentRecord>();
const analyticsStore = new Map<string, AnalyticsPayload>();

export const progressBus = new EventEmitter();
progressBus.setMaxListeners(100);

function pruneExpiredAndExcess(): void {
  const now = Date.now();
  for (const [id, doc] of documents.entries()) {
    if (now - new Date(doc.created_at).getTime() > DOCUMENT_TTL_MS) {
      documents.delete(id);
      analyticsStore.delete(id);
    }
  }

  while (documents.size > MAX_STORED_DOCUMENTS) {
    const oldestKey = documents.keys().next().value;
    if (!oldestKey) break;
    documents.delete(oldestKey);
    analyticsStore.delete(oldestKey);
  }
}

function toProgressEvent(doc: DocumentRecord): DocumentProgressEvent {
  return {
    id: doc.id,
    status: doc.status,
    step: doc.step,
    stage: doc.stage,
    progress: doc.progress,
    totalPages: doc.totalPages,
    processedChunks: doc.processedChunks,
    totalChunks: doc.totalChunks,
    mode: doc.mode,
    error: doc.error,
  };
}

export function createDocument(id: string, filename: string, userId = 1): DocumentRecord {
  pruneExpiredAndExcess();
  const record: DocumentRecord = {
    id,
    filename,
    status: 'processing',
    step: 'extract',
    stage: 'Uploaded PDF. Extracting text layer and page layout...',
    progress: 10,
    user_id: userId,
    created_at: new Date().toISOString(),
  };
  documents.set(id, record);
  return record;
}

export function getDocument(id: string): DocumentRecord | undefined {
  pruneExpiredAndExcess();
  return documents.get(id);
}

export function listDocuments(): DocumentRecord[] {
  pruneExpiredAndExcess();
  return Array.from(documents.values()).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

export function updateDocumentProgress(
  id: string,
  patch: Partial<Omit<DocumentProgressEvent, 'id'>>,
): DocumentRecord | undefined {
  const doc = documents.get(id);
  if (!doc) return undefined;

  if (patch.status !== undefined) doc.status = patch.status;
  if (patch.step !== undefined) doc.step = patch.step;
  if (patch.stage !== undefined) doc.stage = sanitizeErrorMessage(patch.stage);
  if (patch.progress !== undefined) doc.progress = Math.max(0, Math.min(100, Math.round(patch.progress)));
  if (patch.totalPages !== undefined) doc.totalPages = patch.totalPages;
  if (patch.processedChunks !== undefined) doc.processedChunks = patch.processedChunks;
  if (patch.totalChunks !== undefined) doc.totalChunks = patch.totalChunks;
  if (patch.mode !== undefined) doc.mode = patch.mode;

  if (patch.error) {
    doc.error = sanitizeErrorMessage(patch.error);
  } else if (patch.status && patch.status !== 'failed') {
    delete doc.error;
  }

  progressBus.emit(id, toProgressEvent(doc));
  return doc;
}

export function updateDocumentStatus(
  id: string,
  status: DocumentStatus,
  error?: string,
): DocumentRecord | undefined {
  return updateDocumentProgress(id, {
    status,
    step: status === 'completed' ? 'completed' : status === 'failed' ? 'failed' : undefined,
    stage:
      status === 'completed'
        ? 'Analysis complete. Study workspace ready.'
        : status === 'failed'
          ? error || 'Document analysis failed.'
          : undefined,
    progress: status === 'completed' ? 100 : undefined,
    error,
  });
}

export function saveAnalytics(documentId: string, payload: AnalyticsPayload): void {
  analyticsStore.set(documentId, payload);
}

export function getAnalytics(documentId: string): AnalyticsPayload | undefined {
  return analyticsStore.get(documentId);
}

export function deleteDocument(documentId: string): boolean {
  analyticsStore.delete(documentId);
  return documents.delete(documentId);
}

export function clearStore(): void {
  documents.clear();
  analyticsStore.clear();
  progressBus.removeAllListeners();
}
