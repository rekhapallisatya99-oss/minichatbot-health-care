import type {
  ChatMessageRecord,
  DocumentChunkSummary,
  DocumentRecord,
  GlossaryResult,
  HealthResponse,
  KnowledgeBaseStats,
  SearchHit,
  UploadResponse,
} from './types';

export class ApiResponseError extends Error {
  status: number;
  isNonJson: boolean;
  isSpaFallback: boolean;
  endpoint: string;

  constructor(
    message: string,
    status: number,
    endpoint: string,
    options?: { isNonJson?: boolean; isSpaFallback?: boolean }
  ) {
    super(message);
    this.name = 'ApiResponseError';
    this.status = status;
    this.endpoint = endpoint;
    this.isNonJson = Boolean(options?.isNonJson);
    this.isSpaFallback = Boolean(options?.isSpaFallback);
  }
}

async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  return fetch(url, {
    ...init,
    headers,
    cache: 'no-store',
    credentials: 'same-origin',
  });
}

function extractSafeHtmlTitle(html: string): string | null {
  const match = html.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
  return match?.[1]?.trim() || null;
}

function errorMessageFromPayload(payload: unknown, fallback: string): string {
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    return trimmed || fallback;
  }
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    for (const key of ['message', 'reason', 'detail', 'error']) {
      const value = record[key];
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
      if (value && typeof value === 'object') {
        const nested = errorMessageFromPayload(value, '');
        if (nested) return nested;
      }
    }
  }
  return fallback;
}

async function parseJson<T>(res: Response, endpoint: string): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();

  if (!rawText) {
    if (!res.ok) {
      throw new ApiResponseError(`Request failed with status ${res.status}.`, res.status, endpoint);
    }
    throw new ApiResponseError(
      `The server returned an empty response for ${endpoint} (HTTP ${res.status}).`,
      res.status,
      endpoint,
      { isNonJson: true }
    );
  }

  const trimmed = rawText.trimStart();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    trimmed.toLowerCase().startsWith('<!doctype') ||
    trimmed.toLowerCase().startsWith('<html');

  if (looksLikeHtml) {
    const htmlTitle = extractSafeHtmlTitle(rawText);
    const isSpaFallback = Boolean(htmlTitle && htmlTitle.toLowerCase().includes('medibot'));
    const message = isSpaFallback
      ? `This preview link is serving the static interface without the MediBot backend API (${endpoint} returned the app HTML page). Open the Development App preview or run the server with "npm start" to enable PDF upload, vector search, and Gemini answers.`
      : `Received an HTML page instead of API data from ${endpoint} (HTTP ${res.status}${htmlTitle ? `: "${htmlTitle}"` : ''}).`;

    throw new ApiResponseError(message, res.status, endpoint, {
      isNonJson: true,
      isSpaFallback,
    });
  }

  if (
    !res.ok &&
    res.status === 404 &&
    trimmed.toLowerCase().includes('not_found') &&
    trimmed.toLowerCase().includes('the page could not be found')
  ) {
    throw new ApiResponseError(
      `The MediBot backend is not deployed at ${endpoint}. Deploy the Render service and use its URL to upload PDFs.`,
      res.status,
      endpoint,
      { isNonJson: true }
    );
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawText);
  } catch {
    throw new ApiResponseError(
      `Could not parse JSON from ${endpoint} (HTTP ${res.status}).`,
      res.status,
      endpoint,
      { isNonJson: true }
    );
  }

  if (!res.ok) {
    const errObj = payload as {
      error?: unknown;
      errors?: Array<{ fileName?: string; reason?: string }>;
    } | null;
    const detailedList = Array.isArray(errObj?.errors)
      ? errObj.errors
          .map((e) => (e.fileName ? `${e.fileName}: ${e.reason ?? 'Upload failed'}` : e.reason ?? ''))
          .filter(Boolean)
          .join(' ')
      : '';
    throw new ApiResponseError(
      errorMessageFromPayload(
        errObj?.error,
        detailedList || `Request failed with status ${res.status}.`
      ),
      res.status,
      endpoint
    );
  }

  return payload as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const endpoint = '/api/health';
  const res = await apiFetch(endpoint);
  return parseJson<HealthResponse>(res, endpoint);
}

export async function fetchDocuments(): Promise<{
  documents: DocumentRecord[];
  stats: KnowledgeBaseStats;
}> {
  const endpoint = '/api/documents';
  const res = await apiFetch(endpoint);
  return parseJson(res, endpoint);
}

const DIRECT_UPLOAD_THRESHOLD_BYTES = 8 * 1024 * 1024; // Stream PDFs above 8 MB in chunks
const DEFAULT_CHUNK_BYTES = 8 * 1024 * 1024;

export interface UploadProgressInfo {
  fileName: string;
  percent: number;
  phase: 'uploading' | 'processing';
}

async function uploadLargePdfInChunks(
  file: File,
  onProgress?: (info: UploadProgressInfo) => void
): Promise<UploadResponse> {
  onProgress?.({ fileName: file.name, percent: 0, phase: 'uploading' });

  const initRes = await apiFetch('/api/documents/upload/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: file.name, fileSize: file.size }),
  });
  const initData = await parseJson<{ uploadId: string; chunkSize: number }>(
    initRes,
    '/api/documents/upload/init'
  );

  const uploadId = initData.uploadId;
  const chunkSize = Math.min(Math.max(initData.chunkSize || DEFAULT_CHUNK_BYTES, 1024 * 1024), 10 * 1024 * 1024);

  try {
    let offset = 0;
    let index = 0;
    while (offset < file.size) {
      const end = Math.min(offset + chunkSize, file.size);
      const blob = file.slice(offset, end);
      const chunkEndpoint = `/api/documents/upload/chunk?uploadId=${encodeURIComponent(uploadId)}&index=${index}`;
      const chunkRes = await apiFetch(chunkEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: blob,
      });
      await parseJson(chunkRes, '/api/documents/upload/chunk');
      offset = end;
      index += 1;
      const percent = Math.min(99, Math.round((offset / file.size) * 100));
      onProgress?.({ fileName: file.name, percent, phase: 'uploading' });
    }

    onProgress?.({ fileName: file.name, percent: 100, phase: 'processing' });
    const completeRes = await apiFetch('/api/documents/upload/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId }),
    });
    return parseJson<UploadResponse>(completeRes, '/api/documents/upload/complete');
  } catch (err) {
    // Best-effort cleanup of partial server upload
    void apiFetch(`/api/documents/upload/${encodeURIComponent(uploadId)}`, {
      method: 'DELETE',
    }).catch(() => {});
    throw err;
  }
}

export async function uploadPdfs(
  files: File[],
  onProgress?: (info: UploadProgressInfo) => void
): Promise<UploadResponse> {
  const combined: UploadResponse = {
    ingested: [],
    duplicates: [],
    errors: [],
    documents: [],
    stats: { documentCount: 0, totalPages: 0, totalChunks: 0, totalChars: 0 },
  };
  let receivedServerState = false;

  const directBatch: File[] = [];
  const largeFiles: File[] = [];

  for (const file of files) {
    if (file.size > DIRECT_UPLOAD_THRESHOLD_BYTES) {
      largeFiles.push(file);
    } else {
      directBatch.push(file);
    }
  }

  // Upload smaller PDFs in one fast multipart request
  if (directBatch.length > 0) {
    onProgress?.({
      fileName: directBatch.length === 1 ? directBatch[0].name : `${directBatch.length} PDFs`,
      percent: 50,
      phase: 'processing',
    });
    const formData = new FormData();
    for (const file of directBatch) {
      formData.append('files', file);
    }
    const endpoint = '/api/documents/upload';
    const res = await apiFetch(endpoint, {
      method: 'POST',
      body: formData,
    });
    const result = await parseJson<UploadResponse>(res, endpoint);
    combined.ingested.push(...result.ingested);
    combined.duplicates.push(...result.duplicates);
    combined.errors.push(...result.errors);
    combined.documents = result.documents;
    combined.stats = result.stats;
    receivedServerState = true;
  }

  // Upload large PDFs (> 8 MB) in 8 MB chunks so proxies never reject them
  for (const file of largeFiles) {
    try {
      const result = await uploadLargePdfInChunks(file, onProgress);
      combined.ingested.push(...result.ingested);
      combined.duplicates.push(...result.duplicates);
      combined.errors.push(...result.errors);
      combined.documents = result.documents;
      combined.stats = result.stats;
      receivedServerState = true;
    } catch (err) {
      combined.errors.push({
        fileName: file.name,
        reason: err instanceof Error ? err.message : 'Large PDF upload failed.',
      });
    }
  }

  if (!receivedServerState && combined.errors.length > 0) {
    throw new Error(combined.errors.map((e) => `${e.fileName}: ${e.reason}`).join(' '));
  }

  return combined;
}

export async function deleteDocument(docId: string): Promise<{
  deleted: boolean;
  documents: DocumentRecord[];
  stats: KnowledgeBaseStats;
}> {
  const endpoint = `/api/documents/${encodeURIComponent(docId)}`;
  const res = await apiFetch(endpoint, {
    method: 'DELETE',
  });
  return parseJson(res, endpoint);
}

export async function reindexDocument(docId: string): Promise<{
  document: DocumentRecord;
  documents: DocumentRecord[];
  stats: KnowledgeBaseStats;
}> {
  const endpoint = `/api/documents/${encodeURIComponent(docId)}/reindex`;
  const res = await apiFetch(endpoint, {
    method: 'POST',
  });
  return parseJson(res, endpoint);
}

export async function summarizeDocumentApi(docId: string): Promise<{
  documentId: string;
  summary: string;
  documents: DocumentRecord[];
}> {
  const endpoint = `/api/documents/${encodeURIComponent(docId)}/summarize`;
  const res = await apiFetch(endpoint, {
    method: 'POST',
  });
  return parseJson(res, endpoint);
}

export async function fetchDocumentChunks(docId: string): Promise<{
  document: DocumentRecord;
  chunks: DocumentChunkSummary[];
}> {
  const endpoint = `/api/documents/${encodeURIComponent(docId)}/chunks`;
  const res = await apiFetch(endpoint);
  return parseJson(res, endpoint);
}

export async function fetchChatHistory(): Promise<{ messages: ChatMessageRecord[] }> {
  const endpoint = '/api/chat/history';
  const res = await apiFetch(endpoint);
  return parseJson(res, endpoint);
}

export async function clearChatHistoryApi(): Promise<{ cleared: boolean }> {
  const endpoint = '/api/chat/history';
  const res = await apiFetch(endpoint, { method: 'DELETE' });
  return parseJson(res, endpoint);
}

export async function sendChatQuestion(
  question: string,
  documentIds?: string[]
): Promise<{
  userMessage: ChatMessageRecord;
  assistantMessage: ChatMessageRecord;
}> {
  const endpoint = '/api/chat';
  const res = await apiFetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, documentIds }),
  });
  return parseJson(res, endpoint);
}

export async function explainTermApi(
  term: string,
  documentIds?: string[]
): Promise<GlossaryResult> {
  const endpoint = '/api/glossary/explain';
  const res = await apiFetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ term, documentIds }),
  });
  return parseJson<GlossaryResult>(res, endpoint);
}

export async function semanticSearchApi(
  query: string,
  options?: { topK?: number; documentIds?: string[] }
): Promise<{ results: SearchHit[] }> {
  const endpoint = '/api/search';
  const res = await apiFetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      topK: options?.topK ?? 6,
      documentIds: options?.documentIds,
    }),
  });
  return parseJson(res, endpoint);
}
