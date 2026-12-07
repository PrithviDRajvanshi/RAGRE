import { pool } from "./connection.js";
import type { BenchmarkRepository, ExperimentRecord, ExperimentResultRecord } from "../evaluation/benchmark.js";
import type { ScifactQuery, ScifactQrel } from "../data/scifact.js";

export class PostgresBenchmarkRepository implements BenchmarkRepository {
  async checkEmbeddingCoverage(model: string) {
    const result = await pool.query<{ document_count: string; embedding_count: string }>(
      `SELECT (SELECT count(*) FROM documents)::text AS document_count,
              (SELECT count(DISTINCT doc_id) FROM doc_embeddings WHERE model = $1)::text AS embedding_count`, [model]);
    return { documentCount: Number(result.rows[0]!.document_count), embeddingCount: Number(result.rows[0]!.embedding_count) };
  }
  async createExperiment(row: ExperimentRecord) {
    await pool.query(`INSERT INTO experiments (id,label,status,config,dataset_manifest,embedding_model,app_version) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [row.id,row.label,row.status,JSON.stringify(row.config),JSON.stringify(row.datasetManifest),row.embeddingModel,row.appVersion]);
  }
  async updateExperiment(id: string, row: Partial<ExperimentRecord>) {
    const columns: Record<string,string> = { status:"status", startedAt:"started_at", completedAt:"completed_at", aggregateMetrics:"aggregate_metrics", latency:"latency", errorSummary:"error_summary" };
    const updates = Object.entries(row).filter(([key]) => key in columns);
    if (!updates.length) return;
    const sets = updates.map(([key], i) => `${columns[key]} = $${i+2}`);
    const values = updates.map(([key,value]) => ["aggregateMetrics","latency"].includes(key) && value !== null ? JSON.stringify(value) : value);
    await pool.query(`UPDATE experiments SET ${sets.join(", ")} WHERE id = $1`, [id,...values]);
  }
  async saveResult(row: ExperimentResultRecord) {
    await pool.query(`INSERT INTO experiment_results (experiment_id,query_id,status,retrieved,metrics,flags,embedding_ms,search_ms,error_category,error_message) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [row.experimentId,row.queryId,row.status,row.retrieved===null?null:JSON.stringify(row.retrieved),row.metrics===null?null:JSON.stringify(row.metrics),row.flags===null?null:JSON.stringify(row.flags),row.embeddingMs,row.searchMs,row.errorCategory,row.errorMessage]);
  }
  async loadQueries(): Promise<ScifactQuery[]> { const r=await pool.query<ScifactQuery>("SELECT id,text FROM queries ORDER BY id"); return r.rows; }
  async loadQrels(): Promise<ScifactQrel[]> { const r=await pool.query<{query_id:string;doc_id:string;grade:number}>("SELECT query_id,doc_id,grade FROM qrels ORDER BY query_id,doc_id"); return r.rows.map(x=>({queryId:x.query_id,docId:x.doc_id,grade:x.grade})); }
}
