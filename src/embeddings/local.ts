import { pipeline } from "@huggingface/transformers";
import type { EmbeddingProvider, EmbeddingResult } from "./types.js";

export const LOCAL_EMBEDDING_MODEL = "Xenova/all-MiniLM-L6-v2";
export const EMBEDDING_DIMENSIONS = 384;
export const SUPPORTED_EMBEDDING_MODELS = [
  LOCAL_EMBEDDING_MODEL,
  "Xenova/all-MiniLM-L12-v2",
] as const;
export type SupportedEmbeddingModel = (typeof SUPPORTED_EMBEDDING_MODELS)[number];

type FeatureExtractor = (
  texts: string[],
  options: { pooling: "mean"; normalize: true },
) => Promise<{ tolist(): number[][] }>;

export class LocalEmbeddingProvider implements EmbeddingProvider {
  private extractor: FeatureExtractor | undefined;

  constructor(readonly model: SupportedEmbeddingModel = LOCAL_EMBEDDING_MODEL) {}

  async embed(texts: string[]): Promise<EmbeddingResult> {
    if (texts.length === 0) {
      return { embeddings: [], model: this.model, dimensions: EMBEDDING_DIMENSIONS };
    }

    this.extractor ??= (await pipeline(
      "feature-extraction",
      this.model,
    )) as unknown as FeatureExtractor;

    const output = await this.extractor(texts, { pooling: "mean", normalize: true });
    return {
      embeddings: output.tolist(),
      model: this.model,
      dimensions: EMBEDDING_DIMENSIONS,
    };
  }
}
