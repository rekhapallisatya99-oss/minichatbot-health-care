import { errorMessageFromUnknown, getGeminiClient, RAG_CONFIG } from './config.ts';

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function embedBatch(texts: string[]): Promise<number[][]> {
  const ai = getGeminiClient();
  const maxAttempts = 3;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      // Wrap each text in its own Content object so gemini-embedding-2 returns
      // one distinct embedding vector per input chunk instead of merging them.
      const response = await ai.models.embedContent({
        model: RAG_CONFIG.embeddingModel,
        contents: texts.map((text) => ({ parts: [{ text }] })),
        config: { outputDimensionality: RAG_CONFIG.embeddingDimensions },
      });

      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== texts.length) {
        throw new Error(
          `Embedding service returned ${embeddings.length} vectors for ${texts.length} inputs.`
        );
      }

      return embeddings.map((item) => {
        const values = item.values;
        if (!Array.isArray(values) || values.length === 0) {
          throw new Error('Received empty embedding vector from Gemini API.');
        }
        return values;
      });
    } catch (err) {
      lastErr = err;
      const msg = errorMessageFromUnknown(err, '').toLowerCase();
      const retryable =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('timeout') ||
        msg.includes('network') ||
        msg.includes('overloaded');
      if (!retryable || attempt === maxAttempts) {
        break;
      }
      await sleep(600 * Math.pow(2, attempt - 1));
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(errorMessageFromUnknown(lastErr, 'The embedding service failed unexpectedly.'));
}

export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const allVectors: number[][] = [];
  const batchSize = RAG_CONFIG.embeddingBatchSize;

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const vectors = await embedBatch(batch);
    allVectors.push(...vectors);
  }

  return allVectors;
}

export async function generateQueryEmbedding(query: string): Promise<number[]> {
  const [vector] = await generateEmbeddings([query.trim()]);
  if (!vector) {
    throw new Error('Failed to generate embedding for your question.');
  }
  return vector;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}
