import fs from 'node:fs';
import { ensureDirectories, resolveSafePdfPath, STORE_FILE } from './config.ts';
import { cosineSimilarity } from './embeddings.ts';
import type {
  ChatMessageRecord,
  DocumentChunk,
  DocumentRecord,
  RetrievedChunk,
  VectorStoreData,
} from './types.ts';

function emptyStore(): VectorStoreData {
  return {
    documents: [],
    chunks: [],
    chatHistory: [],
    updatedAt: new Date().toISOString(),
  };
}

class VectorStore {
  private data: VectorStoreData;

  constructor() {
    ensureDirectories();
    this.data = this.load();
  }

  private load(): VectorStoreData {
    try {
      if (!fs.existsSync(STORE_FILE)) {
        return emptyStore();
      }
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<VectorStoreData>;
      return {
        documents: Array.isArray(parsed.documents) ? parsed.documents : [],
        chunks: Array.isArray(parsed.chunks) ? parsed.chunks : [],
        chatHistory: Array.isArray(parsed.chatHistory) ? parsed.chatHistory : [],
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    } catch {
      return emptyStore();
    }
  }

  private persist(): void {
    ensureDirectories();
    this.data.updatedAt = new Date().toISOString();
    const tmpPath = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.data), 'utf-8');
    fs.renameSync(tmpPath, STORE_FILE);
  }

  listDocuments(): DocumentRecord[] {
    return [...this.data.documents].sort(
      (a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()
    );
  }

  getDocumentById(id: string): DocumentRecord | undefined {
    return this.data.documents.find((doc) => doc.id === id);
  }

  findDocumentBySha256(sha256: string): DocumentRecord | undefined {
    return this.data.documents.find((doc) => doc.sha256 === sha256);
  }

  addDocumentWithChunks(doc: DocumentRecord, chunks: DocumentChunk[]): void {
    // Ensure idempotent replacement if same id exists
    this.data.documents = this.data.documents.filter((d) => d.id !== doc.id);
    this.data.chunks = this.data.chunks.filter((c) => c.documentId !== doc.id);
    this.data.documents.push(doc);
    this.data.chunks.push(...chunks);
    this.persist();
  }

  replaceDocumentChunks(docId: string, newChunks: DocumentChunk[], pageCount: number, charCount: number): DocumentRecord | null {
    const doc = this.data.documents.find((d) => d.id === docId);
    if (!doc) return null;
    this.data.chunks = this.data.chunks.filter((c) => c.documentId !== docId);
    this.data.chunks.push(...newChunks);
    doc.chunkCount = newChunks.length;
    doc.pageCount = pageCount;
    doc.charCount = charCount;
    doc.summary = undefined;
    doc.summaryUpdatedAt = undefined;
    this.persist();
    return doc;
  }

  saveDocumentSummary(docId: string, summary: string): DocumentRecord | null {
    const doc = this.data.documents.find((d) => d.id === docId);
    if (!doc) return null;
    doc.summary = summary;
    doc.summaryUpdatedAt = new Date().toISOString();
    this.persist();
    return doc;
  }

  deleteDocument(docId: string): boolean {
    const doc = this.data.documents.find((d) => d.id === docId);
    if (!doc) return false;

    // Safely remove underlying PDF file if present
    try {
      const pdfPath = resolveSafePdfPath(doc.storedFileName);
      if (fs.existsSync(pdfPath)) {
        fs.unlinkSync(pdfPath);
      }
    } catch {
      // Ignore missing or already-removed file
    }

    this.data.documents = this.data.documents.filter((d) => d.id !== docId);
    this.data.chunks = this.data.chunks.filter((c) => c.documentId !== docId);
    this.persist();
    return true;
  }

  getDocumentChunks(docId: string): DocumentChunk[] {
    return this.data.chunks
      .filter((c) => c.documentId === docId)
      .sort((a, b) => a.chunkIndex - b.chunkIndex);
  }

  getStats(): { documentCount: number; totalPages: number; totalChunks: number; totalChars: number } {
    return {
      documentCount: this.data.documents.length,
      totalPages: this.data.documents.reduce((acc, d) => acc + d.pageCount, 0),
      totalChunks: this.data.chunks.length,
      totalChars: this.data.documents.reduce((acc, d) => acc + d.charCount, 0),
    };
  }

  search(
    queryEmbedding: number[],
    options: { topK: number; documentIds?: string[]; minScore?: number }
  ): RetrievedChunk[] {
    const filterSet =
      options.documentIds && options.documentIds.length > 0 ? new Set(options.documentIds) : null;
    const minScore = options.minScore ?? -1;

    const scored: RetrievedChunk[] = [];
    for (const chunk of this.data.chunks) {
      if (filterSet && !filterSet.has(chunk.documentId)) continue;
      const score = cosineSimilarity(queryEmbedding, chunk.embedding);
      if (score >= minScore) {
        scored.push({ chunk, score });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, options.topK);
  }

  listChatHistory(): ChatMessageRecord[] {
    return [...this.data.chatHistory];
  }

  appendChatMessages(messages: ChatMessageRecord[]): void {
    this.data.chatHistory.push(...messages);
    // Keep reasonable persistent history cap
    if (this.data.chatHistory.length > 200) {
      this.data.chatHistory = this.data.chatHistory.slice(-200);
    }
    this.persist();
  }

  clearChatHistory(): void {
    this.data.chatHistory = [];
    this.persist();
  }
}

export const vectorStore = new VectorStore();
