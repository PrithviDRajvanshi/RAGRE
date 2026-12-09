import { pool } from "../db/connection.js";
import { compare } from "../experiments/comparison.js";
import type { ComparableExperiment } from "../experiments/comparison.js";
import type { AggregateResult } from "../evaluation/types.js";

async function loadExperiment(id: string): Promise<ComparableExperiment> {
  const experimentResult = await pool.query<{
    id: string; dataset_manifest: unknown; aggregate_metrics: AggregateResult;
    latency: { p50: number | null; p95: number | null } | null;
  }>("SELECT id, dataset_manifest, aggregate_metrics, latency FROM experiments WHERE id = $1", [id]);
  const experiment = experimentResult.rows[0];
  if (!experiment) throw new Error(`Experiment not found: ${id}`);
  const rows = await pool.query<{
    query_id: string; status: "success" | "failed" | "skipped"; metrics: Record<string, number | null> | null;
  }>("SELECT query_id, status, metrics FROM experiment_results WHERE experiment_id = $1 ORDER BY query_id", [id]);
  return {
    id: experiment.id, datasetManifest: experiment.dataset_manifest,
    aggregateMetrics: experiment.aggregate_metrics, latency: experiment.latency,
    results: rows.rows.map((row) => ({ queryId: row.query_id, status: row.status, metrics: row.metrics })),
  };
}

function fmt(value: number | null): string { return value === null ? "n/a" : value.toFixed(4); }
function printChange(label: string, change: { baseline: number | null; candidate: number | null; absolute: number | null; relative: number | null }): void {
  console.log(`${label}: ${fmt(change.baseline)} -> ${fmt(change.candidate)} (absolute ${fmt(change.absolute)}, relative ${fmt(change.relative === null ? null : change.relative * 100)}%)`);
}

async function main(): Promise<void> {
  const [baselineId, candidateId, ...extra] = process.argv.slice(2);
  if (!baselineId || !candidateId || extra.length) throw new Error("Usage: npm run compare -- <baselineId> <candidateId>");
  try {
    const [baseline, candidate] = await Promise.all([loadExperiment(baselineId), loadExperiment(candidateId)]);
    const result = compare(baseline, candidate);
    console.log(`Comparison ${result.baselineId} -> ${result.candidateId}`);
    for (const [name, change] of Object.entries(result.metrics)) printChange(name, change);
    printChange("Latency p50 ms", result.latency.p50);
    printChange("Latency p95 ms", result.latency.p95);
    console.log(`Errors: ${result.errorCounts.baseline} -> ${result.errorCounts.candidate} (change ${result.errorCounts.candidate - result.errorCounts.baseline})`);
    console.log(`Regressed queries (${result.regressedQueryIds.length}): ${result.regressedQueryIds.join(", ") || "none"}`);
    console.log(`Improved queries (${result.improvedQueryIds.length}): ${result.improvedQueryIds.join(", ") || "none"}`);
  } finally { await pool.end(); }
}

main().catch((error: unknown) => { console.error("Comparison failed:", error); process.exitCode = 1; });
