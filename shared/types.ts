export const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

export const SUPPORTED_EXTENSIONS = ['.txt', '.md', '.csv', '.pdf'] as const;
export type SupportedExtension = (typeof SUPPORTED_EXTENSIONS)[number];

export interface IngestedPage {
  pageNumber: number;
  startOffset: number;
  endOffset: number;
  text: string;
}

export interface IngestedDocument {
  docId: string;
  docName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  charCount: number;
  wordCount: number;
  pageCount: number;
  pages: IngestedPage[];
  text: string;
  isSample: boolean;
  uploadedAt: string;
}

export interface ChunkConfig {
  chunkSize: number;
  chunkOverlap: number;
}

export interface DocumentChunk {
  chunkId: string;
  chunkIndex: number;
  docId: string;
  docName: string;
  text: string;
  startOffset: number;
  endOffset: number;
  overlapPrefixChars: number;
  overlapSuffixChars: number;
  pageRange: [number, number] | null;
  charCount: number;
  estimatedTokens: number;
}

export interface RetrievedPassage {
  chunk: DocumentChunk;
  score: number;
  bm25Score: number;
  cosineScore: number;
  termCoverage: number;
  matchedTerms: string[];
  aboveThreshold: boolean;
}

export interface CitationReference {
  chunkId: string;
  docId: string;
  docName: string;
  score: number;
  excerpt: string;
}

export interface QueryConfig {
  topK: number;
  relevanceThreshold: number;
}

export interface QueryResponse {
  query: string;
  abstained: boolean;
  abstentionReason: string | null;
  answer: string;
  citedChunkIds: string[];
  citations: CitationReference[];
  retrievedPassages: RetrievedPassage[];
  topScore: number;
  thresholdUsed: number;
  promptIsolationApplied: boolean;
  injectionSignalsDetected: string[];
  modelUsed: string | null;
  latencyMs: number;
}

export interface CorpusSnapshot {
  documents: IngestedDocument[];
  chunks: DocumentChunk[];
  config: ChunkConfig;
}
