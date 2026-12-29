import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  ensureDirectories,
  formatGeminiError,
  RAG_CONFIG,
  resolveSafePdfPath,
  resolveSafeUploadPath,
  UPLOADS_DIR,
} from './server/config.ts';
import { chunkDocumentPages } from './server/chunking.ts';
import { generateEmbeddings, generateQueryEmbedding } from './server/embeddings.ts';
import { extractPdfPages, extractPdfPagesFromFile } from './server/pdfProcessor.ts';
import { explainMedicalTerm, runRagChat, summarizeDocument } from './server/ragChain.ts';
import { vectorStore } from './server/vectorStore.ts';
import type { DocumentChunk, DocumentRecord } from './server/types.ts';

ensureDirectories();

// Remove stale partial uploads older than 2 hours
function cleanupStaleUploads(): void {
  try {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    for (const entry of fs.readdirSync(UPLOADS_DIR)) {
      if (!entry.endsWith('.part')) continue;
      const fullPath = path.resolve(UPLOADS_DIR, path.basename(entry));
      if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) continue;
      const stat = fs.statSync(fullPath);
      if (stat.mtimeMs < cutoff) {
        fs.unlinkSync(fullPath);
      }
    }
  } catch {
    // Best-effort cleanup
  }
}
cleanupStaleUploads();

interface ChunkUploadSession {
  id: string;
  fileName: string;
  expectedSize: number;
  receivedBytes: number;
  nextChunkIndex: number;
  partPath: string;
  createdAt: number;
}

const uploadSessions = new Map<string, ChunkUploadSession>();

function safeUnlink(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Ignore cleanup errors
  }
}

function hashFileStream(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function moveFileSync(src: string, dest: string): void {
  try {
    fs.renameSync(src, dest);
  } catch {
    fs.copyFileSync(src, dest);
    safeUnlink(src);
  }
}

function sanitizeDisplayName(originalName: string): string {
  const base = path.basename(originalName || 'document.pdf');
  return base.replace(/[\r\n\t<>:"/\\|?*\u0000-\u001F]/g, '_').slice(0, 140) || 'document.pdf';
}

function parseIdArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  return cleaned.length > 0 ? cleaned : undefined;
}

async function ingestPdfFromDisk(
  tempPath: string,
  displayName: string,
  fileSize: number
): Promise<
  | { status: 'ingested'; doc: DocumentRecord }
  | { status: 'duplicate'; existingName: string }
> {
  const sha256 = await hashFileStream(tempPath);
  const existing = vectorStore.findDocumentBySha256(sha256);
  if (existing) {
    safeUnlink(tempPath);
    return { status: 'duplicate', existingName: existing.name };
  }

  // 1. Validate & extract PDF pages directly from file
  const processed = await extractPdfPagesFromFile(tempPath, displayName);

  // 2. Chunk text preserving page numbers
  const documentId = crypto.randomUUID();
  const rawChunks = chunkDocumentPages(documentId, displayName, processed.pages);
  if (rawChunks.length === 0) {
    throw new Error(`"${displayName}" did not produce enough readable text chunks to index.`);
  }

  // 3. Generate semantic embeddings using gemini-embedding-2
  const vectors = await generateEmbeddings(rawChunks.map((c) => c.text));
  const embeddedChunks: DocumentChunk[] = rawChunks.map((chunk, i) => ({
    ...chunk,
    embedding: vectors[i],
  }));

  // 4. Move raw PDF safely into persistent storage for future re-indexing
  const storedFileName = `${documentId}.pdf`;
  const safePath = resolveSafePdfPath(storedFileName);
  moveFileSync(tempPath, safePath);

  // 5. Save document metadata & vector chunks
  const docRecord: DocumentRecord = {
    id: documentId,
    name: displayName,
    originalName: displayName,
    sha256,
    fileSize,
    pageCount: processed.pageCount,
    chunkCount: embeddedChunks.length,
    charCount: processed.totalChars,
    uploadedAt: new Date().toISOString(),
    storedFileName,
  };

  vectorStore.addDocumentWithChunks(docRecord, embeddedChunks);
  return { status: 'ingested', doc: docRecord };
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Normalize accidental leading duplicate slashes so //api/* hits Express API routes
app.use((req: Request, _res: Response, next: NextFunction) => {
  if (req.url.startsWith('//')) {
    req.url = req.url.replace(/^\/+/, '/');
  }
  next();
});

// Prevent browser or proxy caching of API responses
app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  next();
});

// Raw binary parser specifically for chunked PDF uploads (well below nginx 32 MB cap)
app.post(
  '/api/documents/upload/chunk',
  express.raw({ type: 'application/octet-stream', limit: '12mb' }),
  (req: Request, res: Response) => {
    const uploadId = typeof req.query.uploadId === 'string' ? req.query.uploadId.trim() : '';
    const index = Number(req.query.index);

    const session = uploadSessions.get(uploadId);
    if (!session) {
      res.status(404).json({ error: 'Upload session not found or expired. Please try again.' });
      return;
    }

    if (!Number.isInteger(index) || index !== session.nextChunkIndex) {
      res.status(409).json({
        error: `Unexpected chunk order (received ${index}, expected ${session.nextChunkIndex}).`,
      });
      return;
    }

    const chunk = req.body as Buffer;
    if (!Buffer.isBuffer(chunk) || chunk.length === 0) {
      res.status(400).json({ error: 'Empty upload chunk received.' });
      return;
    }

    try {
      fs.appendFileSync(session.partPath, chunk);
      session.receivedBytes += chunk.length;
      session.nextChunkIndex += 1;
      res.json({
        uploadId,
        receivedBytes: session.receivedBytes,
        nextChunkIndex: session.nextChunkIndex,
      });
    } catch {
      safeUnlink(session.partPath);
      uploadSessions.delete(uploadId);
      res.status(500).json({ error: 'Failed to store uploaded file chunk on server.' });
    }
  }
);

app.use(express.json({ limit: '2mb' }));

// Disk-based upload for direct multi-PDF uploads (avoids large RAM buffers)
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDirectories();
      cb(null, UPLOADS_DIR);
    },
    filename: (_req, _file, cb) => {
      cb(null, `${crypto.randomUUID()}.part`);
    },
  }),
  limits: {
    files: RAG_CONFIG.maxFilesPerRequest,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    // Some browsers/OS send empty or x-pdf MIME types for valid PDFs; real PDF bytes are verified on disk.
    if (ext === '.pdf' || file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error(`"${file.originalname}" is not a PDF file. Only .pdf documents are accepted.`));
    }
  },
});

// Health & knowledge base stats
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    hasApiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    models: {
      generation: RAG_CONFIG.generationModel,
      embedding: RAG_CONFIG.embeddingModel,
    },
    limits: {
      maxUploadBytes: null,
      uploadChunkBytes: RAG_CONFIG.uploadChunkBytes,
    },
    stats: vectorStore.getStats(),
  });
});

// List uploaded documents
app.get('/api/documents', (_req: Request, res: Response) => {
  res.json({
    documents: vectorStore.listDocuments(),
    stats: vectorStore.getStats(),
  });
});

// Initialize chunked upload session for large PDFs (no artificial file size cap)
app.post('/api/documents/upload/init', (req: Request, res: Response) => {
  const rawName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
  const fileSize = Number(req.body?.fileSize);

  if (!rawName) {
    res.status(400).json({ error: 'File name is required.' });
    return;
  }
  const displayName = sanitizeDisplayName(rawName);
  if (path.extname(displayName).toLowerCase() !== '.pdf') {
    res.status(400).json({ error: `"${displayName}" is not a PDF file. Only .pdf documents are accepted.` });
    return;
  }
  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    res.status(400).json({ error: 'Invalid file size.' });
    return;
  }

  try {
    ensureDirectories();
    const uploadId = crypto.randomUUID();
    const partPath = resolveSafeUploadPath(uploadId);
    fs.writeFileSync(partPath, Buffer.alloc(0));

    uploadSessions.set(uploadId, {
      id: uploadId,
      fileName: displayName,
      expectedSize: fileSize,
      receivedBytes: 0,
      nextChunkIndex: 0,
      partPath,
      createdAt: Date.now(),
    });

    res.json({
      uploadId,
      chunkSize: RAG_CONFIG.uploadChunkBytes,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to start upload session.';
    res.status(500).json({ error: msg });
  }
});

// Finalize chunked upload and ingest PDF into RAG vector store
app.post('/api/documents/upload/complete', async (req: Request, res: Response) => {
  req.setTimeout(10 * 60 * 1000);
  res.setTimeout(10 * 60 * 1000);

  const uploadId = typeof req.body?.uploadId === 'string' ? req.body.uploadId.trim() : '';
  const session = uploadSessions.get(uploadId);
  if (!session) {
    res.status(404).json({ error: 'Upload session not found or expired. Please try again.' });
    return;
  }

  uploadSessions.delete(uploadId);

  try {
    const stat = fs.statSync(session.partPath);
    if (stat.size !== session.expectedSize) {
      safeUnlink(session.partPath);
      res.status(400).json({
        error: `Upload incomplete (${stat.size} of ${session.expectedSize} bytes received). Please try uploading again.`,
      });
      return;
    }

    const outcome = await ingestPdfFromDisk(session.partPath, session.fileName, stat.size);
    if (outcome.status === 'duplicate') {
      res.json({
        ingested: [],
        duplicates: [{ fileName: session.fileName, existingName: outcome.existingName }],
        errors: [],
        documents: vectorStore.listDocuments(),
        stats: vectorStore.getStats(),
      });
      return;
    }

    res.json({
      ingested: [outcome.doc],
      duplicates: [],
      errors: [],
      documents: vectorStore.listDocuments(),
      stats: vectorStore.getStats(),
    });
  } catch (err) {
    safeUnlink(session.partPath);
    const formatted = formatGeminiError(err);
    res.status(formatted.status === 500 ? 400 : formatted.status).json({
      error: formatted.message,
      ingested: [],
      duplicates: [],
      errors: [{ fileName: session.fileName, reason: formatted.message }],
      documents: vectorStore.listDocuments(),
      stats: vectorStore.getStats(),
    });
  }
});

// Cancel/clean up a chunked upload session
app.delete('/api/documents/upload/:uploadId', (req: Request, res: Response) => {
  const uploadId = String(req.params.uploadId || '').trim();
  const session = uploadSessions.get(uploadId);
  if (session) {
    safeUnlink(session.partPath);
    uploadSessions.delete(uploadId);
  }
  res.json({ cancelled: true });
});

// Direct upload & ingest for PDFs (diskStorage, no artificial file size cap)
app.post('/api/documents/upload', (req: Request, res: Response) => {
  req.setTimeout(10 * 60 * 1000);
  res.setTimeout(10 * 60 * 1000);

  upload.array('files', RAG_CONFIG.maxFilesPerRequest)(req, res, async (uploadErr: unknown) => {
    if (uploadErr) {
      const msg = uploadErr instanceof Error ? uploadErr.message : 'File upload failed.';
      res.status(400).json({ error: msg });
      return;
    }

    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Please select at least one PDF file to upload.' });
      return;
    }

    const ingested: DocumentRecord[] = [];
    const duplicates: Array<{ fileName: string; existingName: string }> = [];
    const errors: Array<{ fileName: string; reason: string }> = [];

    for (const file of files) {
      const displayName = sanitizeDisplayName(file.originalname);
      try {
        const outcome = await ingestPdfFromDisk(file.path, displayName, file.size);
        if (outcome.status === 'duplicate') {
          duplicates.push({ fileName: displayName, existingName: outcome.existingName });
        } else {
          ingested.push(outcome.doc);
        }
      } catch (err) {
        safeUnlink(file.path);
        const formatted = formatGeminiError(err);
        errors.push({ fileName: displayName, reason: formatted.message });
      }
    }

    const status = ingested.length === 0 && duplicates.length === 0 && errors.length > 0 ? 400 : 200;
    const errorMessage =
      status === 400
        ? errors.map((e) => `${e.fileName}: ${e.reason}`).join(' ')
        : undefined;
    res.status(status).json({
      ...(errorMessage ? { error: errorMessage } : {}),
      ingested,
      duplicates,
      errors,
      documents: vectorStore.listDocuments(),
      stats: vectorStore.getStats(),
    });
  });
});

// Delete a document and its embeddings
app.delete('/api/documents/:id', (req: Request, res: Response) => {
  const docId = String(req.params.id || '').trim();
  if (!docId) {
    res.status(400).json({ error: 'Document ID is required.' });
    return;
  }
  const deleted = vectorStore.deleteDocument(docId);
  if (!deleted) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  res.json({
    deleted: true,
    documents: vectorStore.listDocuments(),
    stats: vectorStore.getStats(),
  });
});

// Re-index an existing PDF (re-extract, re-chunk, re-embed)
app.post('/api/documents/:id/reindex', async (req: Request, res: Response) => {
  const docId = String(req.params.id || '').trim();
  const doc = vectorStore.getDocumentById(docId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  try {
    const safePath = resolveSafePdfPath(doc.storedFileName);
    if (!fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Source PDF file is missing on disk. Please delete and re-upload it.' });
      return;
    }

    const buffer = fs.readFileSync(safePath);
    const processed = await extractPdfPages(buffer, doc.name);
    const rawChunks = chunkDocumentPages(doc.id, doc.name, processed.pages);
    if (rawChunks.length === 0) {
      res.status(400).json({ error: 'Re-indexing produced no valid text chunks.' });
      return;
    }

    const vectors = await generateEmbeddings(rawChunks.map((c) => c.text));
    const embeddedChunks: DocumentChunk[] = rawChunks.map((chunk, i) => ({
      ...chunk,
      embedding: vectors[i],
    }));

    const updated = vectorStore.replaceDocumentChunks(
      doc.id,
      embeddedChunks,
      processed.pageCount,
      processed.totalChars
    );

    res.json({
      document: updated,
      documents: vectorStore.listDocuments(),
      stats: vectorStore.getStats(),
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Summarize a document strictly from its indexed text
app.post('/api/documents/:id/summarize', async (req: Request, res: Response) => {
  const docId = String(req.params.id || '').trim();
  try {
    const summary = await summarizeDocument(docId);
    res.json({
      documentId: docId,
      summary,
      documents: vectorStore.listDocuments(),
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Inspect chunks for a specific document
app.get('/api/documents/:id/chunks', (req: Request, res: Response) => {
  const docId = String(req.params.id || '').trim();
  const doc = vectorStore.getDocumentById(docId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const chunks = vectorStore.getDocumentChunks(docId).map((c) => ({
    id: c.id,
    documentId: c.documentId,
    documentName: c.documentName,
    pageNumber: c.pageNumber,
    chunkIndex: c.chunkIndex,
    text: c.text,
    charCount: c.charCount,
    embeddingDims: c.embedding.length,
  }));
  res.json({ document: doc, chunks });
});

// Direct semantic chunk search (for Retrieval Explorer)
app.post('/api/search', async (req: Request, res: Response) => {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  const topK = Math.min(Math.max(Number(req.body?.topK) || 6, 1), 15);
  const documentIds = parseIdArray(req.body?.documentIds);

  if (!query) {
    res.status(400).json({ error: 'Please enter a search query.' });
    return;
  }

  if (vectorStore.getStats().totalChunks === 0) {
    res.json({ results: [] });
    return;
  }

  try {
    const embedding = await generateQueryEmbedding(query);
    const hits = vectorStore.search(embedding, { topK, documentIds });
    res.json({
      results: hits.map((hit, idx) => ({
        rank: idx + 1,
        chunkId: hit.chunk.id,
        documentId: hit.chunk.documentId,
        documentName: hit.chunk.documentName,
        pageNumber: hit.chunk.pageNumber,
        chunkIndex: hit.chunk.chunkIndex,
        score: Number(hit.score.toFixed(4)),
        text: hit.chunk.text,
        charCount: hit.chunk.charCount,
      })),
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// RAG Chat endpoints
app.get('/api/chat/history', (_req: Request, res: Response) => {
  res.json({ messages: vectorStore.listChatHistory() });
});

app.delete('/api/chat/history', (_req: Request, res: Response) => {
  vectorStore.clearChatHistory();
  res.json({ cleared: true });
});

app.post('/api/chat', async (req: Request, res: Response) => {
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  const documentIds = parseIdArray(req.body?.documentIds);

  if (!question) {
    res.status(400).json({ error: 'Please enter a question.' });
    return;
  }
  if (question.length > 2000) {
    res.status(400).json({ error: 'Question is too long (maximum 2,000 characters).' });
    return;
  }

  try {
    const result = await runRagChat(question, documentIds);
    res.json(result);
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Medical terminology explainer grounded strictly in uploaded PDFs
app.post('/api/glossary/explain', async (req: Request, res: Response) => {
  const term = typeof req.body?.term === 'string' ? req.body.term.trim() : '';
  const documentIds = parseIdArray(req.body?.documentIds);

  if (!term) {
    res.status(400).json({ error: 'Please enter a medical term.' });
    return;
  }
  if (term.length > 160) {
    res.status(400).json({ error: 'Term must be under 160 characters.' });
    return;
  }

  try {
    const result = await explainMedicalTerm(term, documentIds);
    res.json(result);
  } catch (err) {
    const formatted = formatGeminiError(err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Return JSON 404 for unknown /api routes instead of falling through to SPA HTML
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Global API error handler (handles JSON syntax errors, multer errors, oversized chunks, etc.)
app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err && typeof err === 'object' && 'type' in err && err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  if (err && typeof err === 'object' && 'type' in err && err.type === 'entity.too.large') {
    res.status(413).json({ error: 'Upload chunk exceeded server limit.' });
    return;
  }
  const msg = err instanceof Error ? err.message : 'Unexpected API error.';
  res.status(500).json({ error: msg });
});

async function startServer(): Promise<void> {
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MediBot server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MediBot server:', err);
  process.exit(1);
});
