import crypto from 'node:crypto';
import { RAG_CONFIG } from './config.ts';
import type { DocumentChunk } from './types.ts';

export interface PageText {
  pageNumber: number;
  text: string;
}

export function cleanExtractedText(raw: string): string {
  return raw
    // Normalize line endings and remove null/control characters except tab & newline
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    // Join hyphenated words broken across lines (e.g. "hyper-\ntension" -> "hypertension")
    .replace(/([A-Za-z])-\n([a-z])/g, '$1$2')
    // Collapse excessive blank lines
    .replace(/\n{3,}/g, '\n\n')
    // Collapse horizontal whitespace runs
    .replace(/[ \t]{2,}/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();
}

function splitIntoUnits(text: string, maxSize: number): string[] {
  const paragraphs = text.split(/\n{2,}/).filter(Boolean);
  const units: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= maxSize) {
      units.push(para);
      continue;
    }

    // Split long paragraphs on sentence boundaries
    const sentences = para.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) ?? [para];
    let current = '';

    for (const sentence of sentences) {
      const trimmed = sentence.trim();
      if (!trimmed) continue;

      if (trimmed.length > maxSize) {
        if (current) {
          units.push(current.trim());
          current = '';
        }
        // Hard-wrap extremely long unbroken lines on word boundaries
        let start = 0;
        while (start < trimmed.length) {
          let end = Math.min(start + maxSize, trimmed.length);
          if (end < trimmed.length) {
            const spaceIdx = trimmed.lastIndexOf(' ', end);
            if (spaceIdx > start + Math.floor(maxSize * 0.5)) {
              end = spaceIdx;
            }
          }
          units.push(trimmed.slice(start, end).trim());
          start = end;
        }
        continue;
      }

      if ((current + ' ' + trimmed).trim().length > maxSize) {
        if (current) units.push(current.trim());
        current = trimmed;
      } else {
        current = (current + ' ' + trimmed).trim();
      }
    }

    if (current.trim()) {
      units.push(current.trim());
    }
  }

  return units;
}

export function chunkDocumentPages(
  documentId: string,
  documentName: string,
  pages: PageText[],
  chunkSize = RAG_CONFIG.chunkSizeChars,
  overlap = RAG_CONFIG.chunkOverlapChars
): Array<Omit<DocumentChunk, 'embedding'>> {
  const chunks: Array<Omit<DocumentChunk, 'embedding'>> = [];
  let globalIndex = 0;

  for (const page of pages) {
    const cleaned = cleanExtractedText(page.text);
    if (cleaned.length < RAG_CONFIG.minChunkChars) continue;

    const units = splitIntoUnits(cleaned, chunkSize);
    let buffer = '';

    for (const unit of units) {
      const candidate = buffer ? `${buffer}\n\n${unit}` : unit;

      if (candidate.length <= chunkSize) {
        buffer = candidate;
      } else {
        if (buffer.trim().length >= RAG_CONFIG.minChunkChars) {
          chunks.push({
            id: crypto.randomUUID(),
            documentId,
            documentName,
            pageNumber: page.pageNumber,
            chunkIndex: globalIndex++,
            text: buffer.trim(),
            charCount: buffer.trim().length,
          });
        }

        // Preserve trailing overlap context from previous chunk
        const tail = buffer.length > overlap ? buffer.slice(buffer.length - overlap).trim() : '';
        const spaceStart = tail.indexOf(' ');
        const cleanTail = spaceStart > 0 && spaceStart < 30 ? tail.slice(spaceStart + 1) : tail;
        buffer = cleanTail && cleanTail.length + unit.length + 2 <= chunkSize * 1.15
          ? `${cleanTail}\n\n${unit}`
          : unit;
      }
    }

    if (buffer.trim().length >= RAG_CONFIG.minChunkChars) {
      chunks.push({
        id: crypto.randomUUID(),
        documentId,
        documentName,
        pageNumber: page.pageNumber,
        chunkIndex: globalIndex++,
        text: buffer.trim(),
        charCount: buffer.trim().length,
      });
    }
  }

  return chunks;
}
