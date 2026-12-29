import fs from 'node:fs';
import { extractText } from 'unpdf';
import { cleanExtractedText, type PageText } from './chunking.ts';
import { errorMessageFromUnknown } from './config.ts';

export interface ProcessedPdf {
  pageCount: number;
  pages: PageText[];
  totalChars: number;
}

const PDF_MAGIC = '%PDF-';

export function isValidPdfBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length < 5) return false;
  // PDF header usually starts at byte 0, allow up to 1024 bytes of leading whitespace per PDF spec
  const headerSlice = buffer.subarray(0, Math.min(buffer.length, 1024)).toString('latin1');
  return headerSlice.includes(PDF_MAGIC);
}

export function isValidPdfFile(filePath: string): boolean {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(1024);
    const bytesRead = fs.readSync(fd, header, 0, 1024, 0);
    return isValidPdfBuffer(header.subarray(0, bytesRead));
  } finally {
    fs.closeSync(fd);
  }
}

export async function extractPdfPages(buffer: Buffer, fileName: string): Promise<ProcessedPdf> {
  if (!isValidPdfBuffer(buffer)) {
    throw new Error(`"${fileName}" is not a valid PDF file. Please upload a standard PDF document.`);
  }

  let result: { totalPages: number; text: string[] };
  try {
    // Pass a Uint8Array view backed by a copy only when needed so pdf.js never detaches shared pools
    const bytes = new Uint8Array(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
    );
    result = await extractText(bytes, { mergePages: false });
  } catch (err) {
    const msg = errorMessageFromUnknown(err, '');
    if (msg.toLowerCase().includes('password') || msg.toLowerCase().includes('encrypt')) {
      throw new Error(`"${fileName}" is password-protected or encrypted. Please upload an unlocked PDF.`);
    }
    throw new Error(`Could not read "${fileName}". The PDF may be corrupted or unsupported.`);
  }

  const rawPages = Array.isArray(result.text) ? result.text : [];
  const pages: PageText[] = [];
  let totalChars = 0;

  for (let i = 0; i < rawPages.length; i++) {
    const cleaned = cleanExtractedText(rawPages[i] ?? '');
    if (cleaned.length > 0) {
      pages.push({ pageNumber: i + 1, text: cleaned });
      totalChars += cleaned.length;
    }
  }

  if (pages.length === 0 || totalChars < 30) {
    throw new Error(
      `"${fileName}" contains no extractable text. It may be empty or a scanned image-only PDF.`
    );
  }

  return {
    pageCount: result.totalPages || rawPages.length,
    pages,
    totalChars,
  };
}

export async function extractPdfPagesFromFile(filePath: string, fileName: string): Promise<ProcessedPdf> {
  if (!isValidPdfFile(filePath)) {
    throw new Error(`"${fileName}" is not a valid PDF file. Please upload a standard PDF document.`);
  }
  const buffer = fs.readFileSync(filePath);
  return extractPdfPages(buffer, fileName);
}
