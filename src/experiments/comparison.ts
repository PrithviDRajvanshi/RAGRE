import type { AggregateResult } from "../evaluation/types.js";

export interface ComparableExperiment {
  id: string;
  datasetManifest: unknown;
  aggregateMetrics: AggregateResult;
  latency: { p50: number | null; p95: number | null } | null;
  results: Array<{ queryId: string; status: "success" | "failed" | "skipped"; metrics: Record<string, number | null> | null }>;
}
export interface MetricChange { baseline: number | null; candidate: number | null; absolute: number | null; relative: number | null }
export interface QueryComparison { queryId: string; classification: "improved" | "unchanged" | "regressed"; baselineRR: number | null; candidateRR: number | null }

function manifestHashes(manifest: unknown): unknown {
  if (typeof manifest !== "object" || manifest === null || !("sha256" in manifest)) return manifest;
  return (manifest as { sha256: unknown }).sha256;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function compare(baseline: ComparableExperiment, candidate: ComparableExperiment, epsilon = 1e-6) {
  if (canonicalJson(manifestHashes(baseline.datasetManifest)) !== canonicalJson(manifestHashes(candidate.datasetManifest))) {
    throw new Error("Experiments are incompatible: dataset manifest hashes differ.");
  }
  const baselineIds = baseline.results.map((row) => row.queryId).sort();
  const candidateIds = candidate.results.map((row) => row.queryId).sort();
  if (JSON.stringify(baselineIds) !== JSON.stringify(candidateIds)) {
    throw new Error("Experiments are incompatible: query sets differ.");
  }
  const delta = (before: number | null | undefined, after: number | null | undefined): MetricChange => {
    if (before == null || after == null) return { baseline: before ?? null, candidate: after ?? null, absolute: null, relative: null };
    const absolute = after - before;
    return { baseline: before, candidate: after, absolute, relative: before === 0 ? null : absolute / Math.abs(before) };
  };
  const metricNames = new Set([...Object.keys(baseline.aggregateMetrics.metrics), ...Object.keys(candidate.aggregateMetrics.metrics)]);
  const metrics = Object.fromEntries([...metricNames].map((name) => [name, delta(baseline.aggregateMetrics.metrics[name], candidate.aggregateMetrics.metrics[name])]));
  const baselineById = new Map(baseline.results.map((row) => [row.queryId, row]));
  const queryComparisons = candidate.results.map((row): QueryComparison => {
    const before = baselineById.get(row.queryId)!;
    const baselineRR = before.status === "success" ? before.metrics?.rr ?? null : null;
    const candidateRR = row.status === "success" ? row.metrics?.rr ?? null : null;
    if (baselineRR === null || candidateRR === null || Math.abs(candidateRR - baselineRR) <= epsilon) {
      return { queryId: row.queryId, classification: "unchanged", baselineRR, candidateRR };
    }
    return { queryId: row.queryId, classification: candidateRR > baselineRR ? "improved" : "regressed", baselineRR, candidateRR };
  });
  const latency = {
    p50: delta(baseline.latency?.p50, candidate.latency?.p50),
    p95: delta(baseline.latency?.p95, candidate.latency?.p95),
  };
  const errorCounts = {
    baseline: baseline.results.filter((row) => row.status === "failed").length,
    candidate: candidate.results.filter((row) => row.status === "failed").length,
  };
  return {
    baselineId: baseline.id, candidateId: candidate.id, metrics, latency, errorCounts,
    queries: queryComparisons,
    improvedQueryIds: queryComparisons.filter((row) => row.classification === "improved").map((row) => row.queryId),
    regressedQueryIds: queryComparisons.filter((row) => row.classification === "regressed").map((row) => row.queryId),
  };
}
