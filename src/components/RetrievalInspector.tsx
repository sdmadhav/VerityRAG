import React, { useEffect, useRef } from 'react';
import { ArrowUpRight, CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { QueryConfig, QueryResponse, RetrievedPassage } from '../../shared/types';

interface RetrievalInspectorProps {
  queryConfig: QueryConfig;
  onChangeQueryConfig: (next: QueryConfig) => void;
  latestResponse: QueryResponse | null;
  highlightedChunkId: string | null;
  onSelectChunkForVisualizer: (chunkId: string, docId: string) => void;
}

function highlightMatchedTerms(text: string, terms: string[]): React.ReactNode {
  if (!terms || terms.length === 0) return text;
  const escaped = terms
    .filter((t) => t.length >= 2)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) return text;

  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="bg-blue-100/90 text-blue-950 px-0.5 rounded-xs font-medium">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const RetrievalInspector: React.FC<RetrievalInspectorProps> = ({
  queryConfig,
  onChangeQueryConfig,
  latestResponse,
  highlightedChunkId,
  onSelectChunkForVisualizer,
}) => {
  const passageRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (highlightedChunkId && passageRefs.current[highlightedChunkId]) {
      passageRefs.current[highlightedChunkId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [highlightedChunkId]);

  const passages: RetrievedPassage[] = latestResponse?.retrievedPassages ?? [];
  const citedSet = new Set(latestResponse?.citedChunkIds ?? []);

  return (
    <aside className="bg-white border border-slate-200 rounded-lg flex flex-col">
      <div className="p-5 border-b border-slate-200">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-slate-900">Retrieval Inspector</h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Top-{queryConfig.topK} · Gate ≥ {queryConfig.relevanceThreshold.toFixed(2)}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="topk-slider" className="text-slate-700 font-medium">
                Top-K Passages
              </label>
              <span className="font-mono tabular-nums text-slate-900">{queryConfig.topK}</span>
            </div>
            <input
              id="topk-slider"
              type="range"
              min={1}
              max={8}
              step={1}
              value={queryConfig.topK}
              onChange={(e) =>
                onChangeQueryConfig({
                  ...queryConfig,
                  topK: Number(e.target.value),
                })
              }
              className="w-full accent-blue-700 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label htmlFor="threshold-slider" className="text-slate-700 font-medium">
                Threshold
              </label>
              <span className="font-mono tabular-nums text-slate-900">
                {queryConfig.relevanceThreshold.toFixed(2)}
              </span>
            </div>
            <input
              id="threshold-slider"
              type="range"
              min={0.05}
              max={0.85}
              step={0.05}
              value={queryConfig.relevanceThreshold}
              onChange={(e) =>
                onChangeQueryConfig({
                  ...queryConfig,
                  relevanceThreshold: Number(e.target.value),
                })
              }
              className="w-full accent-blue-700 cursor-pointer"
            />
          </div>
        </div>
      </div>

      {latestResponse && (
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium">
              {latestResponse.abstained ? (
                <>
                  <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                  <span className="text-red-800">Abstention Gate Triggered</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span className="text-emerald-800">Relevance Gate Passed</span>
                </>
              )}
            </span>
            <span className="font-mono tabular-nums text-slate-600">
              Top score: {latestResponse.topScore.toFixed(3)}
            </span>
          </div>

          {latestResponse.injectionSignalsDetected.length > 0 && (
            <div className="p-2.5 rounded-md border border-amber-200 bg-amber-50 text-[11px] text-amber-900 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  Prompt-injection pattern isolated inside &lt;untrusted_document&gt;
                </p>
                <p className="mt-0.5 text-amber-800">
                  {latestResponse.injectionSignalsDetected.join('; ')}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto max-h-[620px] divide-y divide-slate-200">
        {!latestResponse ? (
          <div className="p-6 text-xs text-slate-500 leading-relaxed">
            Submit a question to inspect candidate chunks, hybrid TF-IDF / BM25 relevance scores,
            matched query terms, and threshold decisions.
          </div>
        ) : passages.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 leading-relaxed">
            No candidate passages scored against this query. Ensure at least one document is loaded.
          </div>
        ) : (
          passages.map((p) => {
            const isHighlighted = highlightedChunkId === p.chunk.chunkId;
            const isCited = citedSet.has(p.chunk.chunkId);
            const scorePct = Math.round(p.score * 100);

            return (
              <div
                key={p.chunk.chunkId}
                ref={(el) => {
                  passageRefs.current[p.chunk.chunkId] = el;
                }}
                className={`p-4 transition-colors ${
                  isHighlighted
                    ? 'bg-blue-50/70 ring-2 ring-inset ring-blue-600'
                    : isCited
                      ? 'bg-slate-50/60'
                      : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs">
                      <span className="font-mono font-semibold text-blue-800">
                        {p.chunk.chunkId}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-medium text-slate-900 truncate max-w-[160px]">
                        {p.chunk.docName}
                      </span>
                      {isCited && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-blue-700 font-medium">Cited</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`text-xs font-mono tabular-nums font-semibold ${
                        p.aboveThreshold ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {p.score.toFixed(3)}
                    </span>
                  </div>
                </div>

                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mb-2">
                  <div
                    className={`h-full transition-all ${
                      p.aboveThreshold ? 'bg-emerald-600' : 'bg-red-400'
                    }`}
                    style={{ width: `${Math.max(4, scorePct)}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 mb-2">
                  <span>
                    {p.aboveThreshold ? 'Passed threshold' : 'Below threshold'} · Cov{' '}
                    {p.termCoverage.toFixed(2)} · BM25 {p.bm25Score.toFixed(2)} · Cos{' '}
                    {p.cosineScore.toFixed(2)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectChunkForVisualizer(p.chunk.chunkId, p.chunk.docId)}
                    className="inline-flex items-center gap-0.5 text-blue-700 hover:text-blue-900 font-sans font-medium cursor-pointer"
                  >
                    <span>Chunker</span>
                    <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>

                <p className="text-xs text-slate-700 leading-relaxed line-clamp-5">
                  {highlightMatchedTerms(p.chunk.text, p.matchedTerms)}
                </p>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
