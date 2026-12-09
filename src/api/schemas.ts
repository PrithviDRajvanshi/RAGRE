import { z } from "zod";
import { SUPPORTED_EMBEDDING_MODELS } from "../embeddings/local.js";

export const experimentRequestSchema = z.object({
  label: z.string().trim().min(1).max(120),
  model: z.enum(SUPPORTED_EMBEDDING_MODELS),
  topK: z.number().int().min(1).max(100),
  ks: z.array(z.number().int().min(1).max(100)).min(1).max(10)
    .refine(values => new Set(values).size === values.length, "ks must be unique"),
}).refine(value => value.ks.every(k => k <= value.topK), { message: "Each k must be no greater than topK", path: ["ks"] });

export const resultsQuerySchema = z.object({
  weak: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
