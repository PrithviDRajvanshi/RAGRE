import { describe, expect, it } from "vitest";
import { compare } from "../src/experiments/comparison.js";
import type { ComparableExperiment } from "../src/experiments/comparison.js";

function experiment(id: string, rr: number, queryId = "q1"): ComparableExperiment {
  return {
    id, datasetManifest: { sha256: { corpus: "same" } },
    aggregateMetrics: { scoredCount: 1, skippedCount: 0, metrics: { rr, "ndcg@10": rr } },
    latency: { p50: 10, p95: 20 },
    results: [{ queryId, status: "success", metrics: { rr } }],
  };
}

describe("compare", () => {
  it("reports metric deltas, latency, errors, and query regressions or improvements", () => {
    const baseline = { ...experiment("base", 0.5), results: [
      { queryId: "q1", status: "success" as const, metrics: { rr: 0.5 } },
      { queryId: "q2", status: "success" as const, metrics: { rr: 1 } },
    ], aggregateMetrics: { scoredCount: 2, skippedCount: 0, metrics: { rr: 0.75 } } };
    const candidate = { ...experiment("cand", 0.5), results: [
      { queryId: "q1", status: "success" as const, metrics: { rr: 1 } },
      { queryId: "q2", status: "failed" as const, metrics: null },
    ], aggregateMetrics: { scoredCount: 1, skippedCount: 0, metrics: { rr: 1 } }, latency: { p50: 8, p95: 18 } };
    const result = compare(baseline, candidate);
    expect(result.metrics.rr).toEqual({ baseline: 0.75, candidate: 1, absolute: 0.25, relative: 1 / 3 });
    expect(result.latency.p50.absolute).toBe(-2);
    expect(result.errorCounts).toEqual({ baseline: 0, candidate: 1 });
    expect(result.improvedQueryIds).toEqual(["q1"]);
    expect(result.regressedQueryIds).toEqual([]);
    expect(result.queries.find((row) => row.queryId === "q2")?.classification).toBe("unchanged");
  });

  it("rejects differing dataset hashes and query sets with clear reasons", () => {
    expect(() => compare(experiment("base", 1), {
      ...experiment("candidate", 1), datasetManifest: { sha256: { corpus: "other" } },
    })).toThrow(/dataset manifest hashes differ/);
    expect(() => compare(experiment("base", 1), experiment("candidate", 1, "q2"))).toThrow(/query sets differ/);
  });

  it("treats RR changes within epsilon as unchanged", () => {
    const result = compare(experiment("base", 0.5), experiment("candidate", 0.5000001));
    expect(result.queries[0]?.classification).toBe("unchanged");
  });
});
