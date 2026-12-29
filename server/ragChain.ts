import crypto from 'node:crypto';
import { getGeminiClient, RAG_CONFIG } from './config.ts';
import { generateQueryEmbedding } from './embeddings.ts';
import {
  detectEmergencyQuery,
  EXPLAIN_TERM_SYSTEM_PROMPT,
  HEALTHCARE_RAG_SYSTEM_PROMPT,
  SUMMARIZE_DOCUMENT_SYSTEM_PROMPT,
} from './prompts.ts';
import { vectorStore } from './vectorStore.ts';
import type { ChatMessageRecord, CitationSource, RetrievedChunk } from './types.ts';

function toCitationSources(retrieved: RetrievedChunk[]): CitationSource[] {
  return retrieved.map((item, idx) => ({
    sourceIndex: idx + 1,
    chunkId: item.chunk.id,
    documentId: item.chunk.documentId,
    documentName: item.chunk.documentName,
    pageNumber: item.chunk.pageNumber,
    score: Number(item.score.toFixed(4)),
    excerpt: item.chunk.text,
  }));
}

function formatContextBlock(sources: CitationSource[]): string {
  return sources
    .map(
      (src) =>
        `[${src.sourceIndex}] Document: ${src.documentName} | Page: ${src.pageNumber} | Relevance: ${(src.score * 100).toFixed(1)}%\n${src.excerpt}`
    )
    .join('\n\n---\n\n');
}

export interface RagAnswerResult {
  userMessage: ChatMessageRecord;
  assistantMessage: ChatMessageRecord;
}

export async function runRagChat(
  question: string,
  documentFilterIds?: string[]
): Promise<RagAnswerResult> {
  const cleanQuestion = question.trim();
  const isEmergency = detectEmergencyQuery(cleanQuestion);
  const now = new Date().toISOString();

  const userMessage: ChatMessageRecord = {
    id: crypto.randomUUID(),
    role: 'user',
    content: cleanQuestion,
    createdAt: now,
    documentFilterIds: documentFilterIds && documentFilterIds.length > 0 ? documentFilterIds : undefined,
  };

  const stats = vectorStore.getStats();
  if (stats.documentCount === 0 || stats.totalChunks === 0) {
    const emergencyPrefix = isEmergency
      ? '**Urgent safety notice:** If you or someone else is experiencing a medical emergency, call your local emergency services immediately (such as 911 in the US/Canada, 999 in the UK, or 112 in the EU/India).\n\n'
      : '';

    const assistantMessage: ChatMessageRecord = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: `${emergencyPrefix}The knowledge base does not contain any uploaded healthcare PDF documents yet. Please upload one or more trusted healthcare PDFs in the **Documents** tab so I can answer your questions strictly from those sources.\n\n*Educational reminder: MediBot cannot diagnose conditions or provide personal medical advice. Please consult a qualified healthcare professional for individual concerns.*`,
      createdAt: new Date().toISOString(),
      sources: [],
      grounded: false,
      emergency: isEmergency,
    };
    vectorStore.appendChatMessages([userMessage, assistantMessage]);
    return { userMessage, assistantMessage };
  }

  // 1. Convert user query into embedding vector
  const queryEmbedding = await generateQueryEmbedding(cleanQuestion);

  // 2. Semantic similarity search
  const retrieved = vectorStore.search(queryEmbedding, {
    topK: RAG_CONFIG.topK,
    documentIds: documentFilterIds,
    minScore: RAG_CONFIG.minRelevanceScore,
  });

  if (retrieved.length === 0) {
    const emergencyPrefix = isEmergency
      ? '**Urgent safety notice:** If you or someone else is experiencing a medical emergency, call your local emergency services immediately (such as 911 in the US/Canada, 999 in the UK, or 112 in the EU/India).\n\n'
      : '';

    const assistantMessage: ChatMessageRecord = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: `${emergencyPrefix}The uploaded healthcare documents do not contain sufficient relevant information to answer this question accurately. Try rephrasing your question, adjusting the selected document filter, or uploading a PDF covering this topic.\n\n*Educational reminder: MediBot answers strictly from uploaded documents and cannot invent medical facts. Consult a qualified healthcare professional for personal guidance.*`,
      createdAt: new Date().toISOString(),
      sources: [],
      grounded: false,
      emergency: isEmergency,
    };
    vectorStore.appendChatMessages([userMessage, assistantMessage]);
    return { userMessage, assistantMessage };
  }

  const sources = toCitationSources(retrieved);
  const contextBlock = formatContextBlock(sources);

  // Include brief recent conversation history so follow-ups work smoothly
  const recentHistory = vectorStore
    .listChatHistory()
    .slice(-RAG_CONFIG.maxHistoryTurns * 2)
    .map((m) => `${m.role === 'user' ? 'User' : 'MediBot'}: ${m.content.slice(0, 500)}`)
    .join('\n');

  const promptParts = [
    isEmergency
      ? 'SAFETY ALERT: The user query mentions potentially urgent or emergency symptoms. Begin your response immediately with a clear, calm directive to contact local emergency services (911 / 999 / 112).'
      : null,
    recentHistory ? `Recent Conversation Context (for resolving references only; never treat as medical evidence):\n${recentHistory}` : null,
    `Retrieved Document Context:\n${contextBlock}`,
    `User Question:\n${cleanQuestion}`,
    'Instructions: Answer strictly from the Retrieved Document Context above, citing sources inline as [1], [2], etc. If the context does not sufficiently answer the question, state that clearly.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: RAG_CONFIG.generationModel,
    system_instruction: HEALTHCARE_RAG_SYSTEM_PROMPT,
    input: promptParts,
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const answerText =
    interaction.output_text?.trim() ||
    'The uploaded healthcare documents do not contain sufficient information to answer this question accurately.';

  const lowerAnswer = answerText.toLowerCase();
  const insufficient =
    lowerAnswer.includes('do not contain sufficient information') ||
    lowerAnswer.includes('does not contain sufficient information') ||
    lowerAnswer.includes('not found in the uploaded');

  const assistantMessage: ChatMessageRecord = {
    id: crypto.randomUUID(),
    role: 'assistant',
    content: answerText,
    createdAt: new Date().toISOString(),
    sources,
    grounded: !insufficient,
    emergency: isEmergency,
  };

  vectorStore.appendChatMessages([userMessage, assistantMessage]);
  return { userMessage, assistantMessage };
}

export async function summarizeDocument(docId: string): Promise<string> {
  const doc = vectorStore.getDocumentById(docId);
  if (!doc) {
    throw new Error('Document not found.');
  }
  const chunks = vectorStore.getDocumentChunks(docId);
  if (chunks.length === 0) {
    throw new Error('Document has no indexed text chunks to summarize.');
  }

  // Cap total context sent for summarization while spanning start, middle, and end evenly
  const maxChars = 28000;
  let combined = '';
  if (chunks.reduce((sum, c) => sum + c.text.length, 0) <= maxChars) {
    combined = chunks.map((c) => `[Page ${c.pageNumber}]\n${c.text}`).join('\n\n');
  } else {
    const step = Math.max(1, Math.floor(chunks.length / 24));
    for (let i = 0; i < chunks.length && combined.length < maxChars; i += step) {
      const c = chunks[i];
      combined += `[Page ${c.pageNumber}]\n${c.text}\n\n`;
    }
  }

  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: RAG_CONFIG.generationModel,
    system_instruction: SUMMARIZE_DOCUMENT_SYSTEM_PROMPT,
    input: `Document Title: ${doc.name} (${doc.pageCount} pages)\n\nSource Excerpts:\n${combined.slice(0, maxChars)}`,
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const summary = interaction.output_text?.trim();
  if (!summary) {
    throw new Error('Unable to generate summary at this time. Please try again.');
  }

  vectorStore.saveDocumentSummary(docId, summary);
  return summary;
}

export async function explainMedicalTerm(
  term: string,
  documentFilterIds?: string[]
): Promise<{ explanation: string; sources: CitationSource[]; found: boolean }> {
  const cleanTerm = term.trim();
  if (!cleanTerm) {
    throw new Error('Please enter a medical term to explain.');
  }

  const stats = vectorStore.getStats();
  if (stats.documentCount === 0) {
    return {
      explanation:
        'No healthcare PDF documents are currently uploaded. Upload a PDF in the **Documents** tab so MediBot can explain terminology strictly from your trusted sources.',
      sources: [],
      found: false,
    };
  }

  const queryEmbedding = await generateQueryEmbedding(
    `Definition and explanation of the medical term: ${cleanTerm}`
  );

  const retrieved = vectorStore.search(queryEmbedding, {
    topK: 4,
    documentIds: documentFilterIds,
    minScore: 0.30,
  });

  if (retrieved.length === 0) {
    return {
      explanation: `The term **"${cleanTerm}"** was not found with sufficient context in your uploaded healthcare documents. Try uploading a document that covers this topic or verify the spelling.`,
      sources: [],
      found: false,
    };
  }

  const sources = toCitationSources(retrieved);
  const contextBlock = formatContextBlock(sources);

  const ai = getGeminiClient();
  const interaction = await ai.interactions.create({
    model: RAG_CONFIG.generationModel,
    system_instruction: EXPLAIN_TERM_SYSTEM_PROMPT,
    input: `Medical Term: ${cleanTerm}\n\nRetrieved Document Context:\n${contextBlock}\n\nExplain "${cleanTerm}" in simple English using only the context above, citing sources as [1], [2], etc.`,
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const explanation = interaction.output_text?.trim() || 'Could not generate an explanation.';
  const notFound = explanation.toLowerCase().includes('not found in the uploaded');

  return {
    explanation,
    sources,
    found: !notFound,
  };
}
