import crypto from 'node:crypto';
import path from 'node:path';
import { extractText } from 'unpdf';
import {
  MAX_FILE_SIZE_BYTES,
  SUPPORTED_EXTENSIONS,
  type IngestedDocument,
  type IngestedPage,
  type SupportedExtension,
} from '../shared/types.ts';

export class IngestionError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'IngestionError';
    this.statusCode = statusCode;
  }
}

function getExtension(filename: string): string {
  return path.extname(filename).toLowerCase();
}

function isSupportedExtension(ext: string): ext is SupportedExtension {
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(ext);
}

function normalizeWhitespace(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseCsvRows(raw: string): string[][] {
  const rows: string[][] = [];
  let currentLine = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      currentLine += ch;
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && raw[i + 1] === '\n') {
        i++;
      }
      if (currentLine.trim().length > 0) {
        rows.push(parseCsvLine(currentLine));
      }
      currentLine = '';
    } else {
      currentLine += ch;
    }
  }
  if (currentLine.trim().length > 0) {
    rows.push(parseCsvLine(currentLine));
  }
  return rows;
}

function formatCsvAsStructuredText(raw: string): string {
  const rows = parseCsvRows(raw);
  if (rows.length === 0) {
    return '';
  }
  const headers = rows[0].map((h, idx) => h || `Column_${idx + 1}`);
  if (rows.length === 1) {
    return `CSV Columns: ${headers.join(', ')}.`;
  }

  const lines: string[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const pairs = headers.map((header, idx) => `${header}: ${row[idx] ?? ''}`);
    lines.push(`Record ${r} — ${pairs.join(' | ')}.`);
  }
  return lines.join('\n\n');
}

export async function parseUploadedFile(params: {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
  isSample?: boolean;
}): Promise<IngestedDocument> {
  const safeName = path.basename(params.originalname || 'untitled').trim();
  const ext = getExtension(safeName);

  if (!isSupportedExtension(ext)) {
    throw new IngestionError(
      `Unsupported file format "${ext || 'unknown'}" for "${safeName}". Supported formats: TXT, MD, CSV, and text-based PDF.`
    );
  }

  if (!params.buffer || params.buffer.length === 0) {
    throw new IngestionError(`File "${safeName}" is empty (0 bytes).`);
  }

  if (params.buffer.length > MAX_FILE_SIZE_BYTES) {
    throw new IngestionError(
      `File "${safeName}" exceeds the 2 MB per-file limit (${(params.buffer.length / (1024 * 1024)).toFixed(2)} MB).`
    );
  }

  let extractedText = '';
  const pages: IngestedPage[] = [];
  let pageCount = 1;

  if (ext === '.pdf') {
    const header = params.buffer.subarray(0, 5).toString('ascii');
    if (!header.startsWith('%PDF-')) {
      throw new IngestionError(
        `File "${safeName}" has a .pdf extension but does not appear to be a valid PDF header.`
      );
    }

    let pdfResult: { totalPages: number; text: string[] };
    try {
      pdfResult = await extractText(new Uint8Array(params.buffer), { mergePages: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown PDF decode failure';
      throw new IngestionError(`Failed to parse PDF "${safeName}": ${msg}`);
    }

    pageCount = Math.max(1, pdfResult.totalPages || pdfResult.text.length || 1);
    const cleanedPages = pdfResult.text.map((pageStr) => normalizeWhitespace(pageStr));
    const joinedNonEmpty = cleanedPages.join('').replace(/\s+/g, '');

    if (joinedNonEmpty.length < 20) {
      throw new IngestionError(
        `PDF "${safeName}" contains no extractable text layer (${joinedNonEmpty.length} non-whitespace chars across ${pageCount} page${pageCount === 1 ? '' : 's'}). Scanned image-only PDFs require OCR and cannot be ingested directly.`
      );
    }

    let cursor = 0;
    const pageTexts: string[] = [];
    for (let i = 0; i < cleanedPages.length; i++) {
      const pageText = cleanedPages[i];
      if (!pageText) continue;
      const startOffset = cursor;
      const endOffset = startOffset + pageText.length;
      pages.push({
        pageNumber: i + 1,
        startOffset,
        endOffset,
        text: pageText,
      });
      pageTexts.push(pageText);
      cursor = endOffset + 2; // accounts for "\n\n" separator
    }
    extractedText = pageTexts.join('\n\n');
  } else {
    const rawUtf8 = params.buffer.toString('utf8');
    // Reject obvious binary files disguised as text
    const nullBytes = (rawUtf8.match(/\u0000/g) || []).length;
    if (nullBytes > 8) {
      throw new IngestionError(`File "${safeName}" appears to contain binary data rather than UTF-8 text.`);
    }

    if (ext === '.csv') {
      extractedText = normalizeWhitespace(formatCsvAsStructuredText(rawUtf8));
    } else {
      extractedText = normalizeWhitespace(rawUtf8);
    }

    if (extractedText.replace(/\s+/g, '').length < 10) {
      throw new IngestionError(
        `File "${safeName}" contains insufficient readable text (minimum 10 non-whitespace characters required).`
      );
    }

    pages.push({
      pageNumber: 1,
      startOffset: 0,
      endOffset: extractedText.length,
      text: extractedText,
    });
  }

  return {
    docId: crypto.randomUUID(),
    docName: safeName,
    mimeType: params.mimetype || 'text/plain',
    extension: ext,
    sizeBytes: params.buffer.length,
    charCount: extractedText.length,
    wordCount: countWords(extractedText),
    pageCount,
    pages,
    text: extractedText,
    isSample: Boolean(params.isSample),
    uploadedAt: new Date().toISOString(),
  };
}
