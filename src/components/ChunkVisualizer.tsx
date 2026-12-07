import React, { useEffect, useMemo, useRef } from 'react';
import { Layers, SlidersHorizontal } from 'lucide-react';
import type { ChunkConfig, DocumentChunk, IngestedDocument } from '../../shared/types';

interface ChunkVisualizerProps {
  documents: IngestedDocument[];
  chunks: DocumentChunk[];
  config: ChunkConfig;
  selectedDocId: string | 'all';
  onSelectDoc: (docId: string | 'all') => void;
  onChangeConfig: (next: ChunkConfig) => void;
  highlightedChunkId: string | null;
  onLoadSamples: () => Promise<void>;
  isUpdatingChunks: boolean;
}

export const ChunkVisualizer: React.FC<ChunkVisualizerProps> = ({
  documents,
  chunks,
  config,
  selectedDocId,
  onSelectDoc,
  onChangeConfig,
  highlightedChunkId,
  onLoadSamples,
  isUpdatingChunks,
}) => {
  const chunkRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const visibleChunks = useMemo(() => {
    if (selectedDocId === 'all') return chunks;
    return chunks.filter((c) => c.docId === selectedDocId);
  }, [chunks, selectedDocId]);

  const stats = useMemo(() => {
    if (visibleChunks.length === 0) {
      return { count: 0, avgChars: 0, avgTokens: 0, overlappingChunks: 0 };
    }
    const totalChars = visibleChunks.reduce((acc, c) => acc + c.charCount, 0);
    const totalTokens = visibleChunks.reduce((acc, c) => acc + c.estimatedTokens, 0);
    const overlappingChunks = visibleChunks.filter(
      (c) => c.overlapPrefixChars > 0 || c.overlapSuffixChars > 0
    ).length;

    return {
      count: visibleChunks.length,
      avgChars: Math.round(totalChars / visibleChunks.length),
      avgTokens: Math.round(totalTokens / visibleChunks.length),
      overlappingChunks,
    };
  }, [visibleChunks]);

  useEffect(() => {
    if (highlightedChunkId && chunkRefs.current[highlightedChunkId]) {
      chunkRefs.current[highlightedChunkId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [highlightedChunkId, visibleChunks]);

  const maxAllowedOverlap = Math.floor(config.chunkSize * 0.5);

  const handleSizeChange = (nextSize: number) => {
    const clampedOverlap = Math.min(config.chunkOverlap, Math.floor(nextSize * 0.5));
    onChangeConfig({ chunkSize: nextSize, chunkOverlap: clampedOverlap });
  };

  const handleOverlapChange = (nextOverlap: number) => {
    onChangeConfig({
      chunkSize: config.chunkSize,
      chunkOverlap: Math.min(nextOverlap, maxAllowedOverlap),
    });
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Boundary-Aware Chunk Configuration
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Splits on paragraph and sentence boundaries while preserving exact character spans and
              overlap windows.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <label htmlFor="chunk-doc-filter" className="text-xs font-medium text-slate-600">
              Document:
            </label>
            <select
              id="chunk-doc-filter"
              value={selectedDocId}
              onChange={(e) => onSelectDoc(e.target.value as string | 'all')}
              className="text-xs bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">All documents ({documents.length})</option>
              {documents.map((d) => (
                <option key={d.docId} value={d.docId}>
                  {d.docName}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4">
          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-medium text-slate-800 flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                Target Chunk Size
              </span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {config.chunkSize} chars
              </span>
            </div>
            <input
              type="range"
              min={200}
              max={2400}
              step={50}
              value={config.chunkSize}
              onChange={(e) => handleSizeChange(Number(e.target.value))}
              aria-label="Target chunk size in characters"
              className="w-full accent-blue-700 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-400 mt-1">
              <span>200</span>
              <span>1,300</span>
              <span>2,400</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-medium text-slate-800 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                Character Overlap Cap
              </span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {config.chunkOverlap} chars (max {maxAllowedOverlap})
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={maxAllowedOverlap}
              step={20}
              value={Math.min(config.chunkOverlap, maxAllowedOverlap)}
              onChange={(e) => handleOverlapChange(Number(e.target.value))}
              aria-label="Character overlap cap"
              className="w-full accent-amber-600 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-400 mt-1">
              <span>0</span>
              <span>{Math.round(maxAllowedOverlap / 2)}</span>
              <span>{maxAllowedOverlap}</span>
            </div>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
            <span>
              Chunks: <strong className="text-slate-900">{stats.count}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>
              Avg Length: <strong className="text-slate-900">{stats.avgChars}</strong> chars
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>
              Avg Est. Tokens: <strong className="text-slate-900">~{stats.avgTokens}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span>
              With Overlap: <strong className="text-slate-900">{stats.overlappingChunks}</strong>
            </span>
          </div>

          <div className="flex items-center gap-4 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-amber-100 border border-amber-300 inline-block" />
              Leading overlap from prior chunk
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-xs bg-sky-100 border border-sky-300 inline-block" />
              Trailing overlap into next chunk
            </span>
            {isUpdatingChunks && (
              <span className="font-mono text-blue-700">Recalculating...</span>
            )}
          </div>
        </div>
      </section>

      {visibleChunks.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-lg p-10 text-center">
          <h3 className="text-sm font-semibold text-slate-900 mb-1">
            No Chunks Available to Inspect
          </h3>
          <p className="text-xs text-slate-600 max-w-md mx-auto mb-4 leading-relaxed">
            Upload one or more documents in the corpus sidebar, or load the built-in research briefs
            to inspect sentence-boundary chunks and overlap spans.
          </p>
          <button
            type="button"
            onClick={() => void onLoadSamples()}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Load Sample Research Briefs
          </button>
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          {visibleChunks.map((chunk) => {
            const prefixLen = Math.min(chunk.overlapPrefixChars, chunk.text.length);
            const suffixLen = Math.min(
              chunk.overlapSuffixChars,
              Math.max(0, chunk.text.length - prefixLen)
            );
            const coreEnd = chunk.text.length - suffixLen;

            const prefixText = prefixLen > 0 ? chunk.text.slice(0, prefixLen) : '';
            const coreText = chunk.text.slice(prefixLen, coreEnd);
            const suffixText = suffixLen > 0 ? chunk.text.slice(coreEnd) : '';

            const isHighlighted = highlightedChunkId === chunk.chunkId;

            return (
              <div
                key={chunk.chunkId}
                ref={(el) => {
                  chunkRefs.current[chunk.chunkId] = el;
                }}
                className={`p-5 transition-colors ${
                  isHighlighted ? 'bg-blue-50/50 ring-1 ring-inset ring-blue-500' : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                    <span className="font-mono font-semibold text-blue-800">{chunk.chunkId}</span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-medium text-slate-900">{chunk.docName}</span>
                    {chunk.pageRange && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {chunk.pageRange[0] === chunk.pageRange[1]
                            ? `Page ${chunk.pageRange[0]}`
                            : `Pages ${chunk.pageRange[0]}–${chunk.pageRange[1]}`}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="text-[11px] font-mono tabular-nums text-slate-500 flex flex-wrap items-center gap-x-2">
                    <span>
                      Span [{chunk.startOffset}–{chunk.endOffset}]
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{chunk.charCount} chars</span>
                    <span aria-hidden="true">·</span>
                    <span>~{chunk.estimatedTokens} tokens</span>
                    {(prefixLen > 0 || suffixLen > 0) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-800">
                          Overlap {prefixLen > 0 ? `+${prefixLen} lead` : ''}
                          {prefixLen > 0 && suffixLen > 0 ? ' / ' : ''}
                          {suffixLen > 0 ? `+${suffixLen} trail` : ''}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-slate-800 whitespace-pre-wrap font-normal">
                  {prefixText && (
                    <span
                      title={`Leading overlap: ${prefixLen} chars shared with previous chunk`}
                      className="bg-amber-100/80 text-amber-950 border-b border-amber-300"
                    >
                      {prefixText}
                    </span>
                  )}
                  <span>{coreText}</span>
                  {suffixText && (
                    <span
                      title={`Trailing overlap: ${suffixLen} chars shared with next chunk`}
                      className="bg-sky-100/80 text-sky-950 border-b border-sky-300"
                    >
                      {suffixText}
                    </span>
                  )}
                </p>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
};
