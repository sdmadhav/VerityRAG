import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChunkConfig,
  CorpusSnapshot,
  DocumentChunk,
  IngestedDocument,
  QueryConfig,
  QueryResponse,
} from '../shared/types';
import { ArchitectureView } from './components/ArchitectureView';
import { ChunkVisualizer } from './components/ChunkVisualizer';
import { CorpusSidebar } from './components/CorpusSidebar';
import { QueryWorkspace, type ConversationTurn } from './components/QueryWorkspace';
import { RetrievalInspector } from './components/RetrievalInspector';

type ActiveView = 'query' | 'chunks' | 'architecture';

function createSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sess_${Math.random().toString(36).slice(2, 12)}`;
}

export default function App() {
  const sessionId = useMemo(() => createSessionId(), []);
  const [activeView, setActiveView] = useState<ActiveView>('query');

  const [documents, setDocuments] = useState<IngestedDocument[]>([]);
  const [chunks, setChunks] = useState<DocumentChunk[]>([]);
  const [chunkConfig, setChunkConfig] = useState<ChunkConfig>({
    chunkSize: 650,
    chunkOverlap: 120,
  });
  const [selectedDocId, setSelectedDocId] = useState<string | 'all'>('all');

  const [queryConfig, setQueryConfig] = useState<QueryConfig>({
    topK: 4,
    relevanceThreshold: 0.22,
  });

  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [highlightedChunkId, setHighlightedChunkId] = useState<string | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);

  const [isUploading, setIsUploading] = useState(false);
  const [isLoadingSamples, setIsLoadingSamples] = useState(false);
  const [isUpdatingChunks, setIsUpdatingChunks] = useState(false);
  const [isQuerying, setIsQuerying] = useState(false);

  const [uploadError, setUploadError] = useState<string | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);

  const chunkTimerRef = useRef<number | null>(null);

  const applyCorpusSnapshot = useCallback((snapshot: CorpusSnapshot) => {
    setDocuments(snapshot.documents);
    setChunks(snapshot.chunks);
    setChunkConfig(snapshot.config);
    setSelectedDocId((prev) => {
      if (prev === 'all') return 'all';
      return snapshot.documents.some((d) => d.docId === prev) ? prev : 'all';
    });
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const [healthRes, corpusRes] = await Promise.all([
          fetch('/api/health'),
          fetch('/api/corpus', { headers: { 'x-session-id': sessionId } }),
        ]);
        if (!active) return;
        if (healthRes.ok) {
          const healthData = (await healthRes.json()) as { geminiConfigured?: boolean };
          setGeminiConfigured(Boolean(healthData.geminiConfigured));
        }
        if (corpusRes.ok) {
          const corpusData = (await corpusRes.json()) as CorpusSnapshot;
          applyCorpusSnapshot(corpusData);
        }
      } catch {
        // Non-fatal startup check failure
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [applyCorpusSnapshot, sessionId]);

  const handleUploadFiles = async (files: File[]) => {
    setIsUploading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      for (const file of files) {
        formData.append('files', file);
      }
      const res = await fetch('/api/documents/upload', {
        method: 'POST',
        headers: { 'x-session-id': sessionId },
        body: formData,
      });
      const payload = (await res.json()) as {
        error?: string;
        errors?: Array<{ fileName: string; message: string }>;
        corpus?: CorpusSnapshot;
      };
      if (payload.corpus) {
        applyCorpusSnapshot(payload.corpus);
      }
      if (!res.ok) {
        setUploadError(payload.error || 'Failed to ingest uploaded file.');
      } else if (payload.errors && payload.errors.length > 0) {
        setUploadError(
          payload.errors.map((e) => `${e.fileName}: ${e.message}`).join(' ')
        );
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Network error during file upload.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleLoadSamples = async () => {
    setIsLoadingSamples(true);
    setUploadError(null);
    try {
      const res = await fetch('/api/documents/samples', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-session-id': sessionId,
        },
        body: JSON.stringify({ replace: false }),
      });
      const payload = (await res.json()) as { corpus?: CorpusSnapshot; error?: string };
      if (!res.ok || !payload.corpus) {
        throw new Error(payload.error || 'Failed to load sample research briefs.');
      }
      applyCorpusSnapshot(payload.corpus);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Failed to load sample research briefs.'
      );
    } finally {
      setIsLoadingSamples(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    setUploadError(null);
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(docId)}`, {
        method: 'DELETE',
        headers: { 'x-session-id': sessionId },
      });
      const payload = (await res.json()) as { corpus?: CorpusSnapshot; error?: string };
      if (res.ok && payload.corpus) {
        applyCorpusSnapshot(payload.corpus);
      } else if (payload.error) {
        setUploadError(payload.error);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to delete document.');
    }
  };

  const handleClearAll = async () => {
    setUploadError(null);
    try {
      const res = await fetch('/api/documents', {
        method: 'DELETE',
        headers: { 'x-session-id': sessionId },
      });
      const payload = (await res.json()) as { corpus?: CorpusSnapshot };
      if (res.ok && payload.corpus) {
        applyCorpusSnapshot(payload.corpus);
        setTurns([]);
        setHighlightedChunkId(null);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to clear corpus.');
    }
  };

  const handleChunkConfigChange = (next: ChunkConfig) => {
    setChunkConfig(next);
    if (chunkTimerRef.current !== null) {
      window.clearTimeout(chunkTimerRef.current);
    }
    setIsUpdatingChunks(true);
    chunkTimerRef.current = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/chunks/preview', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-session-id': sessionId,
          },
          body: JSON.stringify(next),
        });
        if (res.ok) {
          const snapshot = (await res.json()) as CorpusSnapshot;
          setChunks(snapshot.chunks);
          setChunkConfig(snapshot.config);
        }
      } finally {
        setIsUpdatingChunks(false);
      }
    }, 120);
  };

  const handleSubmitQuery = async (query: string) => {
    setIsQuerying(true);
    setQueryError(null);
    setHighlightedChunkId(null);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-session-id': sessionId,
        },
        body: JSON.stringify({
          query,
          topK: queryConfig.topK,
          relevanceThreshold: queryConfig.relevanceThreshold,
          chunkSize: chunkConfig.chunkSize,
          chunkOverlap: chunkConfig.chunkOverlap,
        }),
      });

      const data = (await res.json()) as QueryResponse & { error?: string };
      if (!res.ok) {
        if (Array.isArray(data.retrievedPassages) && data.retrievedPassages.length > 0) {
          const turnId = `turn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const partialResponse: QueryResponse = {
            query,
            abstained: true,
            abstentionReason: data.error || 'Upstream synthesis error.',
            answer: `Synthesis unavailable: ${data.error || 'Upstream synthesis error.'} Retrieved passages are still shown in the Retrieval Inspector.`,
            citedChunkIds: [],
            citations: [],
            retrievedPassages: data.retrievedPassages,
            topScore: data.topScore ?? 0,
            thresholdUsed: data.thresholdUsed ?? queryConfig.relevanceThreshold,
            promptIsolationApplied: false,
            injectionSignalsDetected: data.injectionSignalsDetected ?? [],
            modelUsed: null,
            latencyMs: 0,
          };
          setTurns((prev) => [{ id: turnId, query, response: partialResponse }, ...prev]);
        }
        throw new Error(data.error || 'Grounded synthesis failed.');
      }

      const turnId = `turn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setTurns((prev) => [{ id: turnId, query, response: data }, ...prev]);
      if (data.citedChunkIds.length > 0) {
        setHighlightedChunkId(data.citedChunkIds[0]);
      }
    } catch (err) {
      setQueryError(err instanceof Error ? err.message : 'Unexpected query failure.');
    } finally {
      setIsQuerying(false);
    }
  };

  const handleJumpToChunkVisualizer = (chunkId: string, docId: string) => {
    setSelectedDocId(docId);
    setHighlightedChunkId(chunkId);
    setActiveView('chunks');
  };

  const latestResponse = turns.length > 0 ? turns[0].response : null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-8">
        <a
          href="#workspace"
          onClick={(e) => {
            e.preventDefault();
            setActiveView('query');
          }}
          className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          VerityRAG
        </a>

        <nav aria-label="Primary sections" className="flex items-center gap-6 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveView('query')}
            className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 border-b-2 ${
              activeView === 'query'
                ? 'text-slate-900 border-blue-700'
                : 'text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            Ask &amp; Verify
          </button>
          <button
            type="button"
            onClick={() => setActiveView('chunks')}
            className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 border-b-2 ${
              activeView === 'chunks'
                ? 'text-slate-900 border-blue-700'
                : 'text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            Chunk Visualizer
          </button>
          <button
            type="button"
            onClick={() => setActiveView('architecture')}
            className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 border-b-2 ${
              activeView === 'architecture'
                ? 'text-slate-900 border-blue-700'
                : 'text-slate-600 border-transparent hover:text-slate-900'
            }`}
          >
            Architecture
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            disabled={isLoadingSamples}
            onClick={() => void handleLoadSamples()}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isLoadingSamples ? 'Loading Briefs...' : 'Load Sample Briefs'}
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        <CorpusSidebar
          documents={documents}
          selectedDocId={selectedDocId}
          onSelectDoc={(docId) => setSelectedDocId(docId)}
          onUploadFiles={handleUploadFiles}
          onLoadSamples={handleLoadSamples}
          onDeleteDoc={handleDeleteDoc}
          onClearAll={handleClearAll}
          isUploading={isUploading}
          isLoadingSamples={isLoadingSamples}
          uploadError={uploadError}
          onDismissError={() => setUploadError(null)}
        />

        <main className="flex-1 min-w-0 p-6 overflow-y-auto">
          <div className="max-w-[1200px] mx-auto">
            {activeView === 'query' && (
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className="xl:col-span-7 min-w-0">
                  <QueryWorkspace
                    documents={documents}
                    chunkCount={chunks.length}
                    turns={turns}
                    isQuerying={isQuerying}
                    queryError={queryError}
                    onSubmitQuery={handleSubmitQuery}
                    onSelectCitation={(chunkId) => setHighlightedChunkId(chunkId)}
                    highlightedChunkId={highlightedChunkId}
                    onLoadSamples={handleLoadSamples}
                  />
                </div>
                <div className="xl:col-span-5 min-w-0 xl:sticky xl:top-6">
                  <RetrievalInspector
                    queryConfig={queryConfig}
                    onChangeQueryConfig={setQueryConfig}
                    latestResponse={latestResponse}
                    highlightedChunkId={highlightedChunkId}
                    onSelectChunkForVisualizer={handleJumpToChunkVisualizer}
                  />
                </div>
              </div>
            )}

            {activeView === 'chunks' && (
              <ChunkVisualizer
                documents={documents}
                chunks={chunks}
                config={chunkConfig}
                selectedDocId={selectedDocId}
                onSelectDoc={(docId) => setSelectedDocId(docId)}
                onChangeConfig={handleChunkConfigChange}
                highlightedChunkId={highlightedChunkId}
                onLoadSamples={handleLoadSamples}
                isUpdatingChunks={isUpdatingChunks}
              />
            )}

            {activeView === 'architecture' && (
              <ArchitectureView geminiConfigured={geminiConfigured} />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
