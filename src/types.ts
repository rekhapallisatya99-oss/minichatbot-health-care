export type NavView = 'chat' | 'documents' | 'glossary' | 'pipeline';

export interface KnowledgeBaseStats {
  documentCount: number;
  totalPages: number;
  totalChunks: number;
  totalChars: number;
}

export interface DocumentRecord {
  id: string;
  name: string;
  originalName: string;
  sha256: string;
  fileSize: number;
  pageCount: number;
  chunkCount: number;
  charCount: number;
  uploadedAt: string;
  summary?: string;
  summaryUpdatedAt?: string;
}

export interface DocumentChunkSummary {
  id: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  chunkIndex: number;
  text: string;
  charCount: number;
  embeddingDims: number;
}

export interface CitationSource {
  sourceIndex: number;
  chunkId: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  score: number;
  excerpt: string;
}

export interface ChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  sources?: CitationSource[];
  grounded?: boolean;
  emergency?: boolean;
  documentFilterIds?: string[];
}

export interface UploadResponse {
  ingested: DocumentRecord[];
  duplicates: Array<{ fileName: string; existingName: string }>;
  errors: Array<{ fileName: string; reason: string }>;
  documents: DocumentRecord[];
  stats: KnowledgeBaseStats;
}

export interface SearchHit {
  rank: number;
  chunkId: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  chunkIndex: number;
  score: number;
  text: string;
  charCount: number;
}

export interface GlossaryResult {
  explanation: string;
  sources: CitationSource[];
  found: boolean;
}

export interface HealthResponse {
  status: string;
  hasApiKey: boolean;
  models: {
    generation: string;
    embedding: string;
  };
  stats: KnowledgeBaseStats;
}
