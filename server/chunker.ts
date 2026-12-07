import type {
  ChunkConfig,
  DocumentChunk,
  IngestedDocument,
  IngestedPage,
} from '../shared/types.ts';

interface TextSegment {
  start: number;
  end: number;
  text: string;
}

export function normalizeChunkConfig(input?: Partial<ChunkConfig>): ChunkConfig {
  const rawSize = Number(input?.chunkSize ?? 650);
  const rawOverlap = Number(input?.chunkOverlap ?? 120);

  const chunkSize = Math.min(2400, Math.max(200, Math.round(Number.isFinite(rawSize) ? rawSize : 650)));
  const maxOverlap = Math.floor(chunkSize * 0.5);
  const chunkOverlap = Math.min(
    maxOverlap,
    Math.max(0, Math.round(Number.isFinite(rawOverlap) ? rawOverlap : 120))
  );

  return { chunkSize, chunkOverlap };
}

function splitLongSegmentByWords(text: string, baseOffset: number, maxLen: number): TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    while (cursor < text.length && /\s/.test(text[cursor])) {
      cursor++;
    }
    if (cursor >= text.length) break;

    if (text.length - cursor <= maxLen) {
      let end = text.length;
      while (end > cursor && /\s/.test(text[end - 1])) end--;
      if (end > cursor) {
        segments.push({
          start: baseOffset + cursor,
          end: baseOffset + end,
          text: text.slice(cursor, end),
        });
      }
      break;
    }

    let splitAt = cursor + maxLen;
    // Walk back to nearest whitespace boundary
    let spaceIdx = splitAt;
    while (spaceIdx > cursor + Math.floor(maxLen * 0.4) && !/\s/.test(text[spaceIdx])) {
      spaceIdx--;
    }

    if (/\s/.test(text[spaceIdx])) {
      splitAt = spaceIdx;
    }

    let end = splitAt;
    while (end > cursor && /\s/.test(text[end - 1])) end--;
    if (end > cursor) {
      segments.push({
        start: baseOffset + cursor,
        end: baseOffset + end,
        text: text.slice(cursor, end),
      });
    }
    cursor = splitAt;
  }

  return segments;
}

function extractBoundarySegments(fullText: string, maxSegmentLen: number): TextSegment[] {
  const segments: TextSegment[] = [];
  // Locate paragraphs separated by blank lines while preserving exact offsets
  const paragraphRegex = /[^\n]+(?:\n(?!\n)[^\n]+)*/g;
  let paraMatch: RegExpExecArray | null;

  while ((paraMatch = paragraphRegex.exec(fullText)) !== null) {
    const paraStart = paraMatch.index;
    const paraText = paraMatch[0];

    // Split paragraph along sentence boundaries (punctuation followed by whitespace)
    // Avoids splitting common decimals like 68.4% or v1.3
    let sentStart = 0;
    for (let i = 0; i < paraText.length; i++) {
      const ch = paraText[i];
      const isSentenceEndPunct = ch === '.' || ch === '!' || ch === '?';
      if (!isSentenceEndPunct) continue;

      const prevChar = i > 0 ? paraText[i - 1] : '';
      const nextChar = i + 1 < paraText.length ? paraText[i + 1] : '';
      const charAfterNext = i + 2 < paraText.length ? paraText[i + 2] : '';

      // Skip decimal numbers like 3.14
      if (ch === '.' && /\d/.test(prevChar) && /\d/.test(nextChar)) {
        continue;
      }

      // Check for closing quote/bracket after punctuation
      let boundaryEnd = i + 1;
      if (nextChar === '"' || nextChar === "'" || nextChar === ')') {
        boundaryEnd = i + 2;
      }

      const afterBoundary = paraText[boundaryEnd];
      const isFollowedBySpaceOrNewline =
        afterBoundary === undefined || /\s/.test(afterBoundary);

      if (!isFollowedBySpaceOrNewline) continue;
      // If followed by single space + lowercase, likely an abbreviation like "e.g. foo"
      if (ch === '.' && afterBoundary === ' ' && /[a-z]/.test(charAfterNext)) {
        continue;
      }

      let trimmedStart = sentStart;
      while (trimmedStart < boundaryEnd && /\s/.test(paraText[trimmedStart])) {
        trimmedStart++;
      }
      let trimmedEnd = boundaryEnd;
      while (trimmedEnd > trimmedStart && /\s/.test(paraText[trimmedEnd - 1])) {
        trimmedEnd--;
      }

      if (trimmedEnd > trimmedStart) {
        const piece = paraText.slice(trimmedStart, trimmedEnd);
        const absStart = paraStart + trimmedStart;
        if (piece.length > maxSegmentLen) {
          segments.push(...splitLongSegmentByWords(piece, absStart, maxSegmentLen));
        } else {
          segments.push({
            start: absStart,
            end: paraStart + trimmedEnd,
            text: piece,
          });
        }
      }
      sentStart = boundaryEnd;
    }

    // Remainder of paragraph
    let remStart = sentStart;
    while (remStart < paraText.length && /\s/.test(paraText[remStart])) {
      remStart++;
    }
    let remEnd = paraText.length;
    while (remEnd > remStart && /\s/.test(paraText[remEnd - 1])) {
      remEnd--;
    }
    if (remEnd > remStart) {
      const piece = paraText.slice(remStart, remEnd);
      const absStart = paraStart + remStart;
      if (piece.length > maxSegmentLen) {
        segments.push(...splitLongSegmentByWords(piece, absStart, maxSegmentLen));
      } else {
        segments.push({
          start: absStart,
          end: paraStart + remEnd,
          text: piece,
        });
      }
    }
  }

  return segments;
}

function resolvePageRange(
  pages: IngestedPage[],
  startOffset: number,
  endOffset: number
): [number, number] | null {
  if (!pages || pages.length === 0) return null;
  const overlappingPages = pages
    .filter((p) => p.endOffset > startOffset && p.startOffset < endOffset)
    .map((p) => p.pageNumber);

  if (overlappingPages.length === 0) {
    return [pages[0].pageNumber, pages[0].pageNumber];
  }
  return [overlappingPages[0], overlappingPages[overlappingPages.length - 1]];
}

export function chunkDocuments(
  documents: IngestedDocument[],
  rawConfig?: Partial<ChunkConfig>
): DocumentChunk[] {
  const config = normalizeChunkConfig(rawConfig);
  const allChunks: DocumentChunk[] = [];
  let globalCounter = 1;

  for (const doc of documents) {
    const segments = extractBoundarySegments(doc.text, config.chunkSize);
    if (segments.length === 0) continue;

    const docChunks: DocumentChunk[] = [];
    let startSegIdx = 0;

    while (startSegIdx < segments.length) {
      let endSegIdx = startSegIdx;
      const chunkStartOffset = segments[startSegIdx].start;

      while (
        endSegIdx + 1 < segments.length &&
        segments[endSegIdx + 1].end - chunkStartOffset <= config.chunkSize
      ) {
        endSegIdx++;
      }

      const chunkEndOffset = segments[endSegIdx].end;
      const chunkText = doc.text.slice(chunkStartOffset, chunkEndOffset);

      docChunks.push({
        chunkId: `Chunk #${globalCounter}`,
        chunkIndex: globalCounter,
        docId: doc.docId,
        docName: doc.docName,
        text: chunkText,
        startOffset: chunkStartOffset,
        endOffset: chunkEndOffset,
        overlapPrefixChars: 0,
        overlapSuffixChars: 0,
        pageRange: resolvePageRange(doc.pages, chunkStartOffset, chunkEndOffset),
        charCount: chunkText.length,
        estimatedTokens: Math.max(1, Math.ceil(chunkText.length / 4)),
      });
      globalCounter++;

      if (endSegIdx >= segments.length - 1) {
        break;
      }

      // Compute boundary-aligned overlap window for the next chunk
      let nextSegIdx = endSegIdx + 1;
      if (config.chunkOverlap > 0) {
        let candidateIdx = endSegIdx;
        let chosenOverlapIdx: number | null = null;
        while (candidateIdx > startSegIdx) {
          const overlapLen = chunkEndOffset - segments[candidateIdx].start;
          if (overlapLen <= config.chunkOverlap) {
            chosenOverlapIdx = candidateIdx;
            candidateIdx--;
          } else {
            break;
          }
        }
        if (chosenOverlapIdx !== null) {
          nextSegIdx = chosenOverlapIdx;
        }
      }

      // Guard against infinite loop if a single segment cannot advance
      if (nextSegIdx <= startSegIdx) {
        nextSegIdx = endSegIdx + 1;
      }
      startSegIdx = nextSegIdx;
    }

    // Populate exact overlap prefix/suffix lengths between consecutive chunks of this document
    for (let i = 0; i < docChunks.length - 1; i++) {
      const current = docChunks[i];
      const next = docChunks[i + 1];
      if (next.startOffset < current.endOffset) {
        const overlapLen = current.endOffset - next.startOffset;
        current.overlapSuffixChars = overlapLen;
        next.overlapPrefixChars = overlapLen;
      }
    }

    allChunks.push(...docChunks);
  }

  return allChunks;
}
