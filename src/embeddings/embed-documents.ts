import { EMBEDDING_DIMENSIONS } from "./local.js";
import type { EmbeddingProvider } from "./types.js";

export interface EmbeddingDocument { id: string; title: string | null; text: string }
export interface EmbeddingRepository {
  loadMissingDocuments(model: string): Promise<EmbeddingDocument[]>;
  saveEmbeddings(model: string, documents: EmbeddingDocument[], vectors: number[][]): Promise<void>;
  countDocuments(): Promise<number>;
  countEmbeddings(model: string): Promise<number>;
}

export async function embedDocuments(
  model: string,
  provider: EmbeddingProvider,
  repository: EmbeddingRepository,
  options: {
    batchSize?: number;
    onBatch?: (processed: number, total: number) => void;
    onCount?: (model: string, embeddingCount: number, documentCount: number) => void;
  } = {},
): Promise<{ documentCount: number; embeddingCount: number }> {
  const batchSize = options.batchSize ?? 32;
  if (!Number.isInteger(batchSize) || batchSize <= 0) throw new Error("batchSize must be a positive integer.");
  const [documents, documentCount] = await Promise.all([
    repository.loadMissingDocuments(model), repository.countDocuments(),
  ]);

  for (let start = 0; start < documents.length; start += batchSize) {
    const batch = documents.slice(start, start + batchSize);
    const texts = batch.map((document) =>
      document.title?.trim() ? `${document.title}\n\n${document.text}` : document.text,
    );
    const embedded = await provider.embed(texts);
    if (embedded.model !== model || embedded.dimensions !== EMBEDDING_DIMENSIONS) {
      throw new Error(`Embedding provider returned model ${embedded.model} (${embedded.dimensions} dimensions); expected ${model} (${EMBEDDING_DIMENSIONS} dimensions).`);
    }
    if (embedded.embeddings.length !== batch.length) {
      throw new Error(`Embedding provider returned ${embedded.embeddings.length} vectors for ${batch.length} documents.`);
    }
    for (const [index, vector] of embedded.embeddings.entries()) {
      if (vector.length !== EMBEDDING_DIMENSIONS || !vector.every(Number.isFinite)) {
        throw new Error(`Embedding for document ${batch[index]!.id} has an invalid vector; expected ${EMBEDDING_DIMENSIONS} finite values.`);
      }
    }
    await repository.saveEmbeddings(model, batch, embedded.embeddings);
    options.onBatch?.(Math.min(start + batch.length, documents.length), documents.length);
  }

  const embeddingCount = await repository.countEmbeddings(model);
  options.onCount?.(model, embeddingCount, documentCount);
  if (embeddingCount !== documentCount) {
    throw new Error(`Embedding count mismatch for ${model}: found ${embeddingCount} stored rows for ${documentCount} documents.`);
  }
  return { documentCount, embeddingCount };
}
