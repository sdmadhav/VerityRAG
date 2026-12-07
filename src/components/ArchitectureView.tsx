import React from 'react';
import { AlertTriangle, CheckCircle2, FileWarning, Lock, Split, Terminal } from 'lucide-react';

interface ArchitectureViewProps {
  geminiConfigured: boolean | null;
}

export const ArchitectureView: React.FC<ArchitectureViewProps> = ({ geminiConfigured }) => {
  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <h1 className="text-lg font-semibold text-slate-900 mb-1.5">
          Four-Stage Grounded Retrieval Architecture
        </h1>
        <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
          VerityRAG separates deterministic parsing, boundary-aware chunking, and lexical passage
          scoring from server-side Gemini synthesis so every factual claim can be audited back to
          exact character spans and relevance scores.
        </p>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 border border-slate-200 rounded-md bg-slate-50/40">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 mb-1.5">
              <Terminal className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              <span>01. Ingestion Validator &amp; Parser</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Enforces a strict 2 MB per-file cap on both client and Express server. Parses TXT,
              Markdown, structured CSV rows, and text-layer PDFs via <code className="text-slate-800">unpdf</code>{' '}
              while preserving document IDs, names, and page offsets.
            </p>
          </div>

          <div className="p-4 border border-slate-200 rounded-md bg-slate-50/40">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 mb-1.5">
              <Split className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              <span>02. Boundary-Aware Chunker</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Splits on paragraph and sentence boundaries within configurable target window and
              overlap limits. Assigns deterministic <code className="text-slate-800">Chunk #N</code>{' '}
              identifiers, character spans, page ranges, and exact leading/trailing overlap lengths.
            </p>
          </div>

          <div className="p-4 border border-slate-200 rounded-md bg-slate-50/40">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 mb-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>03. Top-K Scorer &amp; Abstention Gate</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Ranks candidate chunks via composite query term coverage, BM25 saturation, and TF-IDF
              cosine similarity. If the highest-scoring passage falls below the configured relevance
              threshold, the backend abstains deterministically without invoking Gemini.
            </p>
          </div>

          <div className="p-4 border border-slate-200 rounded-md bg-slate-50/40">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 mb-1.5">
              <Lock className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              <span>04. Isolated Gemini Synthesis Proxy</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Wraps passing passages inside escaped{' '}
              <code className="text-slate-800">&lt;untrusted_document&gt;</code> tags on the Express
              backend. Instructs Gemini to ignore embedded prompt injections and cite every factual
              claim with validated <code className="text-slate-800">[Chunk #N]</code> references.
            </p>
          </div>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-3">
          <FileWarning className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
          <span>Known Architectural Scope &amp; Limitations</span>
        </div>

        <div className="divide-y divide-slate-200 text-xs text-slate-700">
          <div className="py-3 first:pt-0">
            <p className="font-semibold text-slate-900 mb-1">
              Scanned Image-Only PDFs (No OCR Pipeline)
            </p>
            <p className="leading-relaxed text-slate-600">
              PDF ingestion relies on embedded PDF text streams. Scanned documents or image-only
              PDFs without an OCR text layer contain fewer than 20 extractable characters and are
              rejected with an explicit diagnostic message rather than silently returning empty
              chunks.
            </p>
          </div>

          <div className="py-3">
            <p className="font-semibold text-slate-900 mb-1">
              Single-Session In-Memory Store vs. Persistent Hybrid Vector Index
            </p>
            <p className="leading-relaxed text-slate-600">
              Uploaded documents and computed chunks reside in per-session server memory and reset
              when the server restarts. Retrieval uses zero-dependency lexical BM25 + TF-IDF cosine
              scoring; synonyms or paraphrases without shared root terms score lower than a
              persistent hybrid BM25 + dense vector database.
            </p>
          </div>

          <div className="py-3 last:pb-0 flex items-center justify-between gap-4">
            <div>
              <p className="font-semibold text-slate-900 mb-0.5">Server-Side Gemini Proxy Status</p>
              <p className="text-slate-600">
                API credentials remain strictly in server environment variables.
              </p>
            </div>
            <span
              className={`font-mono text-xs font-medium inline-flex items-center gap-1.5 shrink-0 ${
                geminiConfigured === false ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {geminiConfigured === false ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>GEMINI_API_KEY not detected</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Server-side synthesis ready</span>
                </>
              )}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
};
