import { useState, useRef, useEffect, useCallback } from 'react';

export function resolveApiBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '/api';
  if (trimmed.endsWith('/api')) return trimmed;
  return `${trimmed}/api`;
}

const API_BASE_URL = resolveApiBaseUrl(
  typeof import.meta !== 'undefined' ? import.meta.env?.VITE_API_URL : '',
);

const INITIAL_PROGRESS = {
  step: 'extract',
  stage: 'Validating PDF signature and streaming document...',
  progress: 8,
  totalPages: null,
  processedChunks: 0,
  totalChunks: 0,
  mode: null,
  connectionMode: null,
};

function normalizeAnalyticsPayload(result) {
  return {
    summary: result.summary || '',
    key_points: Array.isArray(result.key_points) ? result.key_points : [],
    timeline_dates: Array.isArray(result.timeline_dates) ? result.timeline_dates : [],
    historians_quotes: Array.isArray(result.historians_quotes) ? result.historians_quotes : [],
    cheat_sheet: Array.isArray(result.cheat_sheet) ? result.cheat_sheet : [],
    flashcards: Array.isArray(result.flashcards) ? result.flashcards : [],
    practice_questions: Array.isArray(result.practice_questions) ? result.practice_questions : [],
    mind_map: result.mind_map && typeof result.mind_map === 'object' ? result.mind_map : null,
    glossary: Array.isArray(result.glossary) ? result.glossary : [],
  };
}

function sleepWithAbort(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Manages PDF upload, real-time Server-Sent Events (SSE) progress streaming,
 * and automatic AbortController-guarded polling fallback if SSE disconnects.
 */
export function useDocumentPipeline() {
  const [loading, setLoading] = useState(false);
  const [progressState, setProgressState] = useState(INITIAL_PROGRESS);
  const [errorMessage, setErrorMessage] = useState('');

  const abortRef = useRef(null);
  const eventSourceRef = useRef(null);

  const closeEventSource = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, []);

  const cancelPipeline = useCallback(() => {
    closeEventSource();
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setLoading(false);
  }, [closeEventSource]);

  useEffect(() => {
    return () => {
      closeEventSource();
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [closeEventSource]);

  const applyServerProgress = useCallback((payload) => {
    if (!payload) return;
    setProgressState((prev) => ({
      step: payload.step || prev.step,
      stage: payload.stage || prev.stage,
      progress: typeof payload.progress === 'number' ? payload.progress : prev.progress,
      totalPages: payload.totalPages ?? prev.totalPages,
      processedChunks: payload.processedChunks ?? prev.processedChunks,
      totalChunks: payload.totalChunks ?? prev.totalChunks,
      mode: payload.mode ?? prev.mode,
      connectionMode: payload.connectionMode ?? prev.connectionMode,
    }));
  }, []);

  const fetchCompletedAnalytics = useCallback(async (docId, fileName, signal, onComplete) => {
    const dataRes = await fetch(`${API_BASE_URL}/document/${docId}/analytics`, { signal });
    const result = await dataRes.json();
    if (signal.aborted) return;

    if (!dataRes.ok || !result) {
      throw new Error(result?.detail || 'Analytics payload was unavailable.');
    }

    const parsedData = normalizeAnalyticsPayload(result);
    setProgressState((prev) => ({
      ...prev,
      step: 'completed',
      stage: 'Analysis complete. Study workspace ready.',
      progress: 100,
    }));
    setLoading(false);
    onComplete(docId, fileName, parsedData);
  }, []);

  const pollFallback = useCallback(
    async (docId, fileName, signal, onComplete) => {
      let attempts = 0;
      const maxAttempts = 150;

      try {
        while (attempts < maxAttempts) {
          if (signal.aborted) return;
          await sleepWithAbort(1200, signal);

          const res = await fetch(`${API_BASE_URL}/document/${docId}`, {
            headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
            signal,
          });
          if (!res.ok) {
            throw new Error(`Status check failed (${res.status})`);
          }
          const statusCheck = await res.json();
          if (signal.aborted) return;

          applyServerProgress(statusCheck);

          if (statusCheck.status === 'completed') {
            await fetchCompletedAnalytics(docId, fileName, signal, onComplete);
            return;
          }
          if (statusCheck.status === 'failed') {
            setErrorMessage(
              statusCheck.error || 'Analytics engine could not process this PDF. Please try again.',
            );
            setLoading(false);
            return;
          }
          attempts++;
        }

        if (!signal.aborted) {
          setErrorMessage('Document analysis timed out. Please try again with a smaller PDF.');
          setLoading(false);
        }
      } catch (err) {
        if (err?.name === 'AbortError' || signal.aborted) return;
        console.error('Fallback polling error:', err);
        setErrorMessage('Lost connection while checking analysis progress. Please retry.');
        setLoading(false);
      }
    },
    [applyServerProgress, fetchCompletedAnalytics],
  );

  const subscribeToProgress = useCallback(
    (docId, fileName, signal, onComplete) => {
      if (typeof EventSource === 'undefined') {
        setProgressState((prev) => ({ ...prev, connectionMode: 'polling' }));
        void pollFallback(docId, fileName, signal, onComplete);
        return;
      }

      let settled = false;
      const es = new EventSource(`${API_BASE_URL}/document/${docId}/events`);
      eventSourceRef.current = es;
      setProgressState((prev) => ({ ...prev, connectionMode: 'sse' }));

      const finish = () => {
        settled = true;
        if (eventSourceRef.current === es) {
          es.close();
          eventSourceRef.current = null;
        }
      };

      es.onmessage = (event) => {
        if (signal.aborted || settled) {
          finish();
          return;
        }
        try {
          const payload = JSON.parse(event.data);
          applyServerProgress(payload);

          if (payload.status === 'completed') {
            finish();
            void fetchCompletedAnalytics(docId, fileName, signal, onComplete).catch((err) => {
              if (err?.name === 'AbortError' || signal.aborted) return;
              setErrorMessage(err?.message || 'Failed to load compiled study kit.');
              setLoading(false);
            });
          } else if (payload.status === 'failed') {
            finish();
            setErrorMessage(
              payload.error || 'Analytics engine could not process this PDF. Please try again.',
            );
            setLoading(false);
          }
        } catch {
          // Ignore malformed heartbeat frames
        }
      };

      es.onerror = () => {
        if (settled || signal.aborted) return;
        finish();
        setProgressState((prev) => ({ ...prev, connectionMode: 'polling' }));
        // Gracefully fall back to polling if SSE proxy drops mid-stream
        void pollFallback(docId, fileName, signal, onComplete);
      };
    },
    [applyServerProgress, fetchCompletedAnalytics, pollFallback],
  );

  const uploadDocument = useCallback(
    async (file, onComplete) => {
      if (!file) return;

      cancelPipeline();
      const controller = new AbortController();
      abortRef.current = controller;

      setErrorMessage('');
      setProgressState({
        ...INITIAL_PROGRESS,
        stage: `Uploading ${file.name} to Pagiverse engine...`,
      });
      setLoading(true);

      const formData = new FormData();
      formData.append('file', file);

      try {
        const response = await fetch(`${API_BASE_URL}/upload`, {
          method: 'POST',
          body: formData,
          signal: controller.signal,
        });
        const result = await response.json();
        if (controller.signal.aborted) return;

        if (!response.ok || !result?.id) {
          setErrorMessage(result?.detail || 'Upload failed. Please verify the PDF and try again.');
          setLoading(false);
          return;
        }

        applyServerProgress(result);

        if (result.status === 'completed') {
          await fetchCompletedAnalytics(result.id, file.name, controller.signal, onComplete);
          return;
        }
        if (result.status === 'failed') {
          setErrorMessage(result.error || 'Document analysis failed.');
          setLoading(false);
          return;
        }

        subscribeToProgress(result.id, file.name, controller.signal, onComplete);
      } catch (error) {
        if (error?.name === 'AbortError' || controller.signal.aborted) return;
        console.error(error);
        setErrorMessage('Could not reach the Pagiverse analytics server. Please try again.');
        setLoading(false);
      }
    },
    [applyServerProgress, cancelPipeline, fetchCompletedAnalytics, subscribeToProgress],
  );

  return {
    loading,
    progressState,
    errorMessage,
    setErrorMessage,
    uploadDocument,
    cancelPipeline,
  };
}
