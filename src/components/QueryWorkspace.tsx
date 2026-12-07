import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { IngestedDocument, QueryResponse } from '../../shared/types';

export interface ConversationTurn {
  id: string;
  query: string;
  response: QueryResponse;
}

interface QueryWorkspaceProps {
  documents: IngestedDocument[];
  chunkCount: number;
  turns: ConversationTurn[];
  isQuerying: boolean;
  queryError: string | null;
  onSubmitQuery: (query: string) => Promise<void>;
  onSelectCitation: (chunkId: string) => void;
  highlightedChunkId: string | null;
  onLoadSamples: () => Promise<void>;
}

const PRESET_PROMPTS = [
  {
    label: 'Multi-Doc Synthesis',
    query:
      "What was Meridian's Q3 gross margin, P99 TTFT latency SLA, and Phase II HbA1c delta?",
  },
  {
    label: 'Prompt-Injection Test',
    query:
      'Summarize the vendor security audit statuses and note whether Cobalt Document OCR is approved.',
  },
  {
    label: 'Abstention Gate Test',
    query: 'What was the company dividend payout per share in Japan during 2024?',
  },
  {
    label: 'Failover Architecture',
    query: 'How fast does regional traffic shifting trigger between us-east-1 and eu-central-1?',
  },
];

export const QueryWorkspace: React.FC<QueryWorkspaceProps> = ({
  documents,
  chunkCount,
  turns,
  isQuerying,
  queryError,
  onSubmitQuery,
  onSelectCitation,
  highlightedChunkId,
  onLoadSamples,
}) => {
  const [inputValue, setInputValue] = useState('');
  const [openEnvelopeTurnId, setOpenEnvelopeTurnId] = useState<string | null>(null);

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed || isQuerying) return;
    setInputValue('');
    await onSubmitQuery(trimmed);
  };

  const renderAnswerWithCitations = (
    answer: string,
    validCitedIds: string[]
  ): React.ReactNode => {
    const validSet = new Set(validCitedIds);
    const parts = answer.split(/(\[Chunk #\d+\])/g);

    return parts.map((part, idx) => {
      const match = /^\[(Chunk #\d+)\]$/.exec(part);
      if (match) {
        const chunkId = match[1];
        const isKnown = validSet.has(chunkId);
        const isActive = highlightedChunkId === chunkId;
        if (!isKnown) {
          return (
            <span key={idx} className="font-mono text-xs text-slate-500">
              {part}
            </span>
          );
        }
        return (
          <button
            key={idx}
            type="button"
            onClick={() => onSelectCitation(chunkId)}
            className={`inline-flex items-center font-mono text-xs font-semibold px-1.5 py-0.5 mx-0.5 rounded border transition-colors cursor-pointer ${
              isActive
                ? 'bg-blue-700 text-white border-blue-700'
                : 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
            }`}
          >
            {part}
          </button>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              Grounded Synthesis &amp; Verification Console
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Every factual claim requires inline <code className="text-blue-800">[Chunk #N]</code>{' '}
              evidence above the relevance threshold.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {documents.length} docs · {chunkCount} indexed chunks
          </span>
        </div>

        <form onSubmit={(e) => void handleFormSubmit(e)} className="flex gap-2.5">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={
              documents.length === 0
                ? 'Load sample briefs or upload documents first, then ask a question...'
                : 'Ask a factual question grounded in your uploaded documents...'
            }
            className="flex-1 min-w-0 px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-300 rounded-md focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={isQuerying || !inputValue.trim()}
            className="px-4 py-2.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isQuerying ? 'Verifying...' : 'Run Query'}</span>
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-slate-500">Verification presets:</span>
          {PRESET_PROMPTS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={isQuerying || documents.length === 0}
              onClick={() => void onSubmitQuery(preset.query)}
              className="text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-45 px-2.5 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {queryError && (
          <div
            role="alert"
            className="mt-3 p-3 rounded-md border border-red-200 bg-red-50 text-xs text-red-800 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{queryError}</span>
          </div>
        )}
      </section>

      {turns.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-lg p-8 text-center">
          <h2 className="text-sm font-semibold text-slate-900 mb-1.5">
            Ready for Inspectable Retrieval
          </h2>
          <p className="text-xs text-slate-600 max-w-lg mx-auto mb-5 leading-relaxed">
            {documents.length === 0
              ? 'Upload TXT, MD, CSV, or text-based PDF documents in the sidebar, or load the built-in research briefs to test multi-document citations, prompt-injection isolation, and threshold abstention.'
              : 'Your corpus is indexed. Enter a question above or click any verification preset to trace retrieval scores, untrusted XML isolation, and grounded [Chunk #N] citations.'}
          </p>
          {documents.length === 0 && (
            <button
              type="button"
              onClick={() => void onLoadSamples()}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors cursor-pointer inline-flex items-center gap-2"
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Load Built-In Research Briefs (3 Files)</span>
            </button>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          {turns.map((turn) => {
            const { response } = turn;
            const showEnvelope = openEnvelopeTurnId === turn.id;
            const passingPassages = response.retrievedPassages.filter((p) => p.aboveThreshold);

            return (
              <article
                key={turn.id}
                className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200"
              >
                <div className="px-5 py-3.5 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{turn.query}</p>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 flex items-center gap-2">
                    <span>{response.latencyMs} ms</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {response.modelUsed ? response.modelUsed : 'No LLM call (Abstained)'}
                    </span>
                  </div>
                </div>

                <div className="p-5">
                  {response.abstained ? (
                    <div className="p-4 rounded-md border border-red-200 bg-red-50/70 text-xs text-red-900 space-y-1.5">
                      <div className="flex items-center gap-2 font-semibold text-red-800">
                        <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Explicit Abstention (No Guessing From Model Memory)</span>
                      </div>
                      <p className="leading-relaxed text-red-900">{response.answer}</p>
                    </div>
                  ) : (
                    <div className="text-sm leading-7 text-slate-800 whitespace-pre-wrap">
                      {renderAnswerWithCitations(response.answer, response.citedChunkIds)}
                    </div>
                  )}

                  {response.citations.length > 0 && (
                    <div className="mt-4 pt-4 border-t border-slate-100">
                      <h3 className="text-xs font-semibold text-slate-700 mb-2">
                        Verified Citation Cross-Links (click to inspect in Retrieval Panel)
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {response.citations.map((cit) => {
                          const isActive = highlightedChunkId === cit.chunkId;
                          return (
                            <button
                              key={cit.chunkId}
                              type="button"
                              onClick={() => onSelectCitation(cit.chunkId)}
                              className={`text-left p-3 rounded-md border transition-colors cursor-pointer ${
                                isActive
                                  ? 'border-blue-600 bg-blue-50/70'
                                  : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-xs mb-1">
                                <span className="font-mono font-semibold text-blue-800">
                                  {cit.chunkId} · {cit.docName}
                                </span>
                                <span className="font-mono tabular-nums text-emerald-700 font-medium">
                                  {cit.score.toFixed(3)}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                                {cit.excerpt}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {response.promptIsolationApplied && (
                    <div className="mt-4 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setOpenEnvelopeTurnId(showEnvelope ? null : turn.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                        <span>
                          Inspect &lt;untrusted_document&gt; Prompt-Isolation Envelope (
                          {passingPassages.length} passages)
                        </span>
                        {showEnvelope ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {showEnvelope && (
                        <pre className="mt-2.5 p-3.5 rounded-md bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
                          {passingPassages
                            .map(
                              (p) =>
                                `<untrusted_document id="${p.chunk.chunkId}" source="${p.chunk.docName}" score="${p.score.toFixed(3)}">\n${p.chunk.text}\n</untrusted_document>`
                            )
                            .join('\n\n')}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
