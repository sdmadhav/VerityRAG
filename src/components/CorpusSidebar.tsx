import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  FileSpreadsheet,
  FileText,
  Info,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  MAX_FILE_SIZE_BYTES,
  SUPPORTED_EXTENSIONS,
  type IngestedDocument,
} from '../../shared/types';

interface CorpusSidebarProps {
  documents: IngestedDocument[];
  selectedDocId: string | 'all';
  onSelectDoc: (docId: string | 'all') => void;
  onUploadFiles: (files: File[]) => Promise<void>;
  onLoadSamples: () => Promise<void>;
  onDeleteDoc: (docId: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  isUploading: boolean;
  isLoadingSamples: boolean;
  uploadError: string | null;
  onDismissError: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileIcon(ext: string) {
  if (ext === '.csv') return FileSpreadsheet;
  return FileText;
}

export const CorpusSidebar: React.FC<CorpusSidebarProps> = ({
  documents,
  selectedDocId,
  onSelectDoc,
  onUploadFiles,
  onLoadSamples,
  onDeleteDoc,
  onClearAll,
  isUploading,
  isLoadingSamples,
  uploadError,
  onDismissError,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [clientGuardError, setClientGuardError] = useState<string | null>(null);

  const validateAndSubmitFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setClientGuardError(null);
    onDismissError();

    const validFiles: File[] = [];
    const rejected: string[] = [];

    for (const file of Array.from(fileList)) {
      const lowerName = file.name.toLowerCase();
      const dotIdx = lowerName.lastIndexOf('.');
      const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : '';

      if (!(SUPPORTED_EXTENSIONS as readonly string[]).includes(ext)) {
        rejected.push(`"${file.name}" unsupported format (allowed: TXT, MD, CSV, PDF).`);
        continue;
      }
      if (file.size === 0) {
        rejected.push(`"${file.name}" is empty (0 bytes).`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        rejected.push(
          `"${file.name}" is ${formatBytes(file.size)} (exceeds 2.00 MB per-file cap).`
        );
        continue;
      }
      validFiles.push(file);
    }

    if (rejected.length > 0) {
      setClientGuardError(rejected.join(' '));
    }
    if (validFiles.length > 0) {
      await onUploadFiles(validFiles);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const activeError = clientGuardError || uploadError;

  return (
    <aside className="w-full lg:w-80 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white flex flex-col">
      <div className="p-5 border-b border-slate-200">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-slate-900">Document Corpus</h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {documents.length} {documents.length === 1 ? 'file' : 'files'}
          </span>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            void validateAndSubmitFiles(e.dataTransfer.files);
          }}
          className={`border border-dashed rounded-lg p-4 text-center transition-colors ${
            isDragging
              ? 'border-blue-600 bg-blue-50/60'
              : 'border-slate-300 bg-slate-50/70 hover:border-slate-400'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".txt,.md,.csv,.pdf,text/plain,text/markdown,text/csv,application/pdf"
            onChange={(e) => void validateAndSubmitFiles(e.target.files)}
            className="hidden"
          />
          <Upload className="w-5 h-5 text-slate-500 mx-auto mb-2" aria-hidden="true" />
          <p className="text-xs font-medium text-slate-800 mb-1">
            Drop TXT, MD, CSV, or text PDF files
          </p>
          <p className="text-xs text-slate-500 mb-3 tabular-nums">
            Maximum 2.00 MB per file
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full px-3 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {isUploading ? 'Ingesting files...' : 'Select Files'}
            </button>
            <button
              type="button"
              disabled={isLoadingSamples}
              onClick={() => void onLoadSamples()}
              className="w-full px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50/70 border border-blue-200 rounded-md hover:bg-blue-100/70 disabled:opacity-50 transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{isLoadingSamples ? 'Loading briefs...' : 'Load Sample Research Briefs'}</span>
            </button>
          </div>
        </div>

        {activeError && (
          <div
            role="alert"
            className="mt-3 p-3 rounded-md border border-red-200 bg-red-50 text-xs text-red-800 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1 leading-relaxed">{activeError}</div>
            <button
              type="button"
              onClick={() => {
                setClientGuardError(null);
                onDismissError();
              }}
              aria-label="Dismiss error"
              className="text-red-500 hover:text-red-700 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
          <button
            type="button"
            onClick={() => onSelectDoc('all')}
            className={`text-xs font-medium cursor-pointer transition-colors ${
              selectedDocId === 'all'
                ? 'text-blue-700 underline underline-offset-4'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Active Documents
          </button>
          {documents.length > 0 && (
            <button
              type="button"
              onClick={() => void onClearAll()}
              className="text-xs text-slate-500 hover:text-red-700 transition-colors cursor-pointer"
            >
              Clear all
            </button>
          )}
        </div>

        {documents.length === 0 ? (
          <div className="p-5 text-xs text-slate-500 leading-relaxed">
            No documents indexed yet. Upload local files above or load the three built-in research
            briefs to inspect boundary-aware chunking and grounded retrieval.
          </div>
        ) : (
          <ul className="divide-y divide-slate-200">
            {documents.map((doc) => {
              const Icon = getFileIcon(doc.extension);
              const isSelected = selectedDocId === doc.docId;
              return (
                <li
                  key={doc.docId}
                  className={`px-5 py-3.5 transition-colors ${
                    isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectDoc(isSelected ? 'all' : doc.docId)}
                      className="flex items-start gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          isSelected ? 'text-blue-700' : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs font-medium truncate ${
                            isSelected ? 'text-blue-900' : 'text-slate-900'
                          }`}
                          title={doc.docName}
                        >
                          {doc.docName}
                        </p>
                        <p className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 flex flex-wrap items-center gap-x-1.5">
                          <span>{doc.extension.replace('.', '').toUpperCase()}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(doc.sizeBytes)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{doc.charCount.toLocaleString()} chars</span>
                          {doc.pageCount > 1 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{doc.pageCount} pp</span>
                            </>
                          )}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteDoc(doc.docId)}
                      aria-label={`Remove ${doc.docName}`}
                      className="p-1 text-slate-400 hover:text-red-600 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="p-5 border-t border-slate-200 bg-slate-50/70">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 mb-1.5">
          <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
          <span>Current Scope &amp; Limitations</span>
        </div>
        <ul className="space-y-1.5 text-[11px] text-slate-600 leading-relaxed">
          <li>
            Text-layer PDFs only: scanned image-only PDFs without embedded text are rejected
            (no OCR engine).
          </li>
          <li>
            Single-session in-memory index using lexical TF-IDF + BM25 scoring rather than a
            persistent hybrid vector store.
          </li>
        </ul>
      </div>
    </aside>
  );
};
