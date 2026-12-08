import type { ExtractedSection } from './extractor.ts';

export interface TextChunk {
  chunkIndex: number;
  pageOrSection: string;
  text: string;
}

const DEFAULT_CHUNK_SIZE = 950;
const DEFAULT_OVERLAP = 150;
const MAX_CHUNKS_PER_DOC = 400;

export function chunkSections(sections: ExtractedSection[]): TextChunk[] {
  const chunks: TextChunk[] = [];
  let chunkIndex = 0;

  for (const section of sections) {
    const clean = section.text.replace(/\s+/g, ' ').trim();
    if (!clean) continue;

    if (clean.length <= DEFAULT_CHUNK_SIZE) {
      chunks.push({
        chunkIndex: chunkIndex++,
        pageOrSection: section.label,
        text: clean,
      });
    } else {
      let start = 0;
      while (start < clean.length && chunks.length < MAX_CHUNKS_PER_DOC) {
        let end = Math.min(start + DEFAULT_CHUNK_SIZE, clean.length);
        if (end < clean.length) {
          const lastSpace = clean.lastIndexOf(' ', end);
          if (lastSpace > start + DEFAULT_CHUNK_SIZE * 0.6) {
            end = lastSpace;
          }
        }
        const piece = clean.slice(start, end).trim();
        if (piece) {
          chunks.push({
            chunkIndex: chunkIndex++,
            pageOrSection: section.label,
            text: piece,
          });
        }
        if (end >= clean.length) break;
        start = Math.max(end - DEFAULT_OVERLAP, start + 1);
      }
    }

    if (chunks.length >= MAX_CHUNKS_PER_DOC) {
      break;
    }
  }

  return chunks;
}
