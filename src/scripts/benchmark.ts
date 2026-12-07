import { pool } from "../db/connection.js";
import { DenseRetriever } from "../retrieval/dense-retriever.js";
import { LocalEmbeddingProvider, LOCAL_EMBEDDING_MODEL, SUPPORTED_EMBEDDING_MODELS, type SupportedEmbeddingModel } from "../embeddings/local.js";
import { runBenchmark, loadScifactInputs } from "../evaluation/benchmark.js";
import type { BenchmarkRepository, ExperimentRecord, ExperimentResultRecord } from "../evaluation/benchmark.js";
import type { ScifactQuery, ScifactQrel } from "../data/scifact.js";
import { execFileSync } from "node:child_process";
import { PostgresBenchmarkRepository } from "../db/benchmark-repository.js";

function parseArgs(args: string[]): { label: string; topK: number; ks: number[]; model: SupportedEmbeddingModel } {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index++) {
    const key = args[index]!;
    if (!key.startsWith("--") || !args[index + 1]) throw new Error(`Invalid argument: ${key}`);
    values.set(key.slice(2), args[++index]!);
  }
  const topK = Number(values.get("topK"));
  const ks = (values.get("ks") ?? "").split(",").map(Number);
  const label = values.get("label") ?? "";
  const model = values.get("model") ?? LOCAL_EMBEDDING_MODEL;
  if (!label || !Number.isInteger(topK) || !ks.length || ks.some((k) => !Number.isInteger(k)) || !SUPPORTED_EMBEDDING_MODELS.includes(model as SupportedEmbeddingModel)) {
    throw new Error("Usage: npm run benchmark -- --label baseline --topK 10 --ks 1,5,10 [--model Xenova/all-MiniLM-L6-v2]");
  }
  return { label, topK, ks, model: model as SupportedEmbeddingModel };
}

function appVersion(): string | null {
  try { return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { return null; }
}

function fmt(value: number | null | undefined): string {
  return value == null ? "n/a" : value.toFixed(4);
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const inputs = await loadScifactInputs();
  const repository = new PostgresBenchmarkRepository();
  try {
    const experiment = await runBenchmark(options, {
      repository, retriever: new DenseRetriever(new LocalEmbeddingProvider(options.model), pool),
      embeddingModel: options.model, datasetManifest: inputs.manifest, appVersion: appVersion(),
    });
    const results = await pool.query<{ status: string }>("SELECT status FROM experiment_results WHERE experiment_id = $1", [experiment.id]);
    const counts = { scored: experiment.aggregateMetrics!.scoredCount, skipped: results.rows.filter((r) => r.status === "skipped").length, failed: results.rows.filter((r) => r.status === "failed").length };
    console.log(`Experiment: ${experiment.id}`);
    console.log(`Counts: scored=${counts.scored}, skipped=${counts.skipped}, failed=${counts.failed}`);
    for (const k of options.ks) console.log(`Recall@${k}: ${fmt(experiment.aggregateMetrics!.metrics[`recall@${k}`])}; Precision@${k}: ${fmt(experiment.aggregateMetrics!.metrics[`precision@${k}`])}; nDCG@${k}: ${fmt(experiment.aggregateMetrics!.metrics[`ndcg@${k}`])}`);
    console.log(`MRR: ${fmt(experiment.aggregateMetrics!.metrics.rr)}`);
    console.log(`Latency ms: p50=${fmt(experiment.latency!.p50)}, p95=${fmt(experiment.latency!.p95)}`);
  } finally { await pool.end(); }
}

main().catch((error: unknown) => { console.error("Benchmark failed:", error); process.exitCode = 1; });
