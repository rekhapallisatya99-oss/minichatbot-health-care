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
  storedFileName: string;
  summary?: string;
  summaryUpdatedAt?: string;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  documentName: string;
  pageNumber: number;
  chunkIndex: number;
  text: string;
  charCount: number;
  embedding: number[];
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
  suggestedFollowUps?: string[];
  documentFilterIds?: string[];
}

export interface VectorStoreData {
  documents: DocumentRecord[];
  chunks: DocumentChunk[];
  chatHistory: ChatMessageRecord[];
  updatedAt: string;
}

export interface RetrievedChunk {
  chunk: DocumentChunk;
  score: number;
}
