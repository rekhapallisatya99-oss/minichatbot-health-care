import path from 'node:path';
import fs from 'node:fs';
import { GoogleGenAI } from '@google/genai';

export const APP_ROOT = process.cwd();
export const DATA_DIR = path.resolve(APP_ROOT, 'data');
export const PDF_DIR = path.resolve(DATA_DIR, 'pdfs');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const STORE_FILE = path.resolve(DATA_DIR, 'medibot_store.json');

export function ensureDirectories(): void {
  fs.mkdirSync(PDF_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function resolveSafePdfPath(storedFileName: string): string {
  const baseName = path.basename(storedFileName);
  const resolved = path.resolve(PDF_DIR, baseName);
  if (!resolved.startsWith(PDF_DIR + path.sep)) {
    throw new Error('Invalid file path.');
  }
  return resolved;
}

export function resolveSafeUploadPath(uploadId: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uploadId)) {
    throw new Error('Invalid upload session ID.');
  }
  const resolved = path.resolve(UPLOADS_DIR, `${uploadId}.part`);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  return resolved;
}

export const RAG_CONFIG = {
  generationModel: 'gemini-helium',
  embeddingModel: 'gemini-embedding-2',
  embeddingDimensions: 768,
  chunkSizeChars: 900,
  chunkOverlapChars: 160,
  minChunkChars: 40,
  topK: 5,
  // Cosine similarity floor to prevent hallucinating answers from unrelated chunks
  minRelevanceScore: 0.32,
  uploadChunkBytes: 8 * 1024 * 1024, // 8 MB per chunk (safely under nginx 32 MB proxy limit)
  maxFilesPerRequest: 25,
  embeddingBatchSize: 16,
  maxHistoryTurns: 6,
};

let cachedAiClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your API key in Settings > Secrets and try again.'
    );
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAiClient;
}

export function errorMessageFromUnknown(err: unknown, fallback = 'An unexpected server error occurred.'): string {
  if (err instanceof Error) {
    return err.message.trim() || fallback;
  }
  if (typeof err === 'string') {
    return err.trim() || fallback;
  }
  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    for (const key of ['message', 'reason', 'detail', 'error', 'statusText']) {
      const value = record[key];
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
      if (value && typeof value === 'object') {
        const nested = errorMessageFromUnknown(value, '');
        if (nested) return nested;
      }
    }
    try {
      const json = JSON.stringify(record);
      if (json && json !== '{}') return json;
    } catch {
      // Fall through to the generic fallback.
    }
  }
  return fallback;
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = errorMessageFromUnknown(err);
  const lower = raw.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 401,
      message: 'The Gemini API key appears invalid or lacks permission. Please verify it in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'API rate limit or quota reached. Please wait a moment and try again.',
    };
  }
  if (
    lower.includes('gemini_api_key is not configured') ||
    lower.includes('gemini api key is not configured')
  ) {
    return {
      status: 503,
      message: raw,
    };
  }
  return {
    status: 500,
    message: raw || 'An unexpected server error occurred while processing your request.',
  };
}
