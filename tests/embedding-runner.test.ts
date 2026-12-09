import { describe, expect, it, vi } from "vitest";
import { embedDocuments } from "../src/embeddings/embed-documents.js";
import type { EmbeddingDocument, EmbeddingRepository } from "../src/embeddings/embed-documents.js";
import type { EmbeddingProvider } from "../src/embeddings/types.js";

class FakeProvider implements EmbeddingProvider {
  readonly requests: string[][] = [];
  constructor(private readonly model: string) {}
  async embed(texts: string[]) {
    this.requests.push(texts);
    return { model: this.model, dimensions: 384, embeddings: texts.map(() => Array(384).fill(0.1)) };
  }
}

class FakeEmbeddingRepository implements EmbeddingRepository {
  stored = new Map<string, number[]>();
  readonly docs: EmbeddingDocument[] = [
    { id: "d1", title: "Title", text: "Body" },
    { id: "d2", title: null, text: "Other body" },
  ];
  async loadMissingDocuments(model: string) { return this.docs.filter((doc) => !this.stored.has(`${model}:${doc.id}`)); }
  async saveEmbeddings(model: string, documents: EmbeddingDocument[], vectors: number[][]) {
    documents.forEach((doc, i) => this.stored.set(`${model}:${doc.id}`, vectors[i]!));
  }
  async countDocuments() { return this.docs.length; }
  async countEmbeddings(model: string) { return [...this.stored.keys()].filter((key) => key.startsWith(`${model}:`)).length; }
}

describe("embedDocuments", () => {
  it("loads the requested model and stores rows labeled with that model", async () => {
    const model = "Xenova/all-MiniLM-L12-v2";
    const provider = new FakeProvider(model);
    const repository = new FakeEmbeddingRepository();
    const result = await embedDocuments(model, provider, repository, { batchSize: 1 });
    expect(provider.requests).toEqual([["Title\n\nBody"], ["Other body"]]);
    expect([...repository.stored.keys()]).toEqual([`${model}:d1`, `${model}:d2`]);
    expect(result).toEqual({ documentCount: 2, embeddingCount: 2 });
  });

  it("fails loudly when the stored row count differs from document count", async () => {
    const repository = new FakeEmbeddingRepository();
    repository.countEmbeddings = async () => 1;
    const reportCount = vi.fn();
    await expect(embedDocuments("Xenova/all-MiniLM-L12-v2", new FakeProvider("Xenova/all-MiniLM-L12-v2"), repository, { onCount: reportCount }))
      .rejects.toThrow(/Embedding count mismatch.*found 1 stored rows for 2 documents/);
    expect(reportCount).toHaveBeenCalledWith("Xenova/all-MiniLM-L12-v2", 1, 2);
  });
});
