import { describe, expect, it } from "vitest";
import { experimentRequestSchema, resultsQuerySchema } from "../src/api/schemas.js";
import { LOCAL_EMBEDDING_MODEL } from "../src/embeddings/local.js";

describe("experiment request schema", () => {
  it("accepts a valid experiment request", () => {
    expect(experimentRequestSchema.safeParse({ label: "baseline", model: LOCAL_EMBEDDING_MODEL, topK: 10, ks: [1, 5, 10] }).success).toBe(true);
  });
  it.each([
    { label: " ", model: LOCAL_EMBEDDING_MODEL, topK: 10, ks: [1] },
    { label: "valid", model: "unknown", topK: 10, ks: [1] },
    { label: "valid", model: LOCAL_EMBEDDING_MODEL, topK: 0, ks: [1] },
    { label: "valid", model: LOCAL_EMBEDDING_MODEL, topK: 2, ks: [1, 3] },
    { label: "valid", model: LOCAL_EMBEDDING_MODEL, topK: 2, ks: [1, 1] },
  ])("rejects invalid requests", request => expect(experimentRequestSchema.safeParse(request).success).toBe(false));
});

describe("results query schema", () => {
  it("applies pagination defaults", () => expect(resultsQuerySchema.parse({})).toEqual({ page: 1, pageSize: 25 }));
  it("rejects out of range page sizes", () => expect(resultsQuerySchema.safeParse({ pageSize: "101" }).success).toBe(false));
});
