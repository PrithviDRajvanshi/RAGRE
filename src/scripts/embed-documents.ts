import { pool } from "../db/connection.js";
import {
  LOCAL_EMBEDDING_MODEL,
  LocalEmbeddingProvider,
  SUPPORTED_EMBEDDING_MODELS,
  type SupportedEmbeddingModel,
} from "../embeddings/local.js";
import { embedDocuments } from "../embeddings/embed-documents.js";
import type { EmbeddingDocument, EmbeddingRepository } from "../embeddings/embed-documents.js";

const BATCH_SIZE = 32;

export function selectedModel(args: string[]): SupportedEmbeddingModel {
  const modelIndex = args.indexOf("--model");
  const model = modelIndex < 0 ? LOCAL_EMBEDDING_MODEL : args[modelIndex + 1];
  if (!model || !SUPPORTED_EMBEDDING_MODELS.includes(model as SupportedEmbeddingModel)) {
    throw new Error(`Unsupported embedding model. Choose: ${SUPPORTED_EMBEDDING_MODELS.join(", ")}`);
  }
  return model as SupportedEmbeddingModel;
}

function vectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

class PostgresEmbeddingRepository implements EmbeddingRepository {
  async loadMissingDocuments(model: string): Promise<EmbeddingDocument[]> {
    const result = await pool.query<EmbeddingDocument>(`
      SELECT d.id, d.title, d.text
      FROM documents AS d
      WHERE NOT EXISTS (
        SELECT 1 FROM doc_embeddings AS e WHERE e.doc_id = d.id AND e.model = $1
      )
      ORDER BY d.id
    `, [model]);
    return result.rows;
  }

  async saveEmbeddings(model: string, documents: EmbeddingDocument[], vectors: number[][]): Promise<void> {
    const values: unknown[] = [];
    const rows = documents.map((document, index) => {
      const offset = index * 3;
      values.push(document.id, model, vectorLiteral(vectors[index]!));
      return `($${offset + 1}, $${offset + 2}, $${offset + 3}::vector)`;
    });
    await pool.query(
      `INSERT INTO doc_embeddings (doc_id, model, embedding) VALUES ${rows.join(", ")}
       ON CONFLICT (doc_id, model) DO NOTHING`,
      values,
    );
  }

  async countDocuments(): Promise<number> {
    const result = await pool.query<{ count: string }>("SELECT count(*)::text AS count FROM documents");
    return Number(result.rows[0]!.count);
  }

  async countEmbeddings(model: string): Promise<number> {
    const result = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM doc_embeddings WHERE model = $1", [model],
    );
    return Number(result.rows[0]!.count);
  }
}

async function main(): Promise<void> {
  const model = selectedModel(process.argv.slice(2));
  try {
    const result = await embedDocuments(
      model,
      new LocalEmbeddingProvider(model),
      new PostgresEmbeddingRepository(),
      {
        batchSize: BATCH_SIZE,
        onBatch: (processed, total) => console.log(`Embedded ${processed} / ${total} missing documents`),
        onCount: (selectedModel, embeddingCount, documentCount) => {
          console.log(`Embedding count verification: model=${selectedModel}, stored=${embeddingCount}/${documentCount}`);
        },
      },
    );
    console.log(`Embedding complete for model=${model}: ${result.embeddingCount} documents stored.`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error("Document embedding failed:", error);
  process.exitCode = 1;
});
