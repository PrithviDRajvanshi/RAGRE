import type { RankedItem } from "./types.js";

/** Remove repeated documents, preserve their first-seen order, and assign 1-based ranks. */
export function dedupeAndRerank(retrieved: RankedItem[]): RankedItem[] {
  const seen = new Set<string>();
  const unique: RankedItem[] = [];

  for (const item of retrieved) {
    if (seen.has(item.documentId)) continue;

    seen.add(item.documentId);
    unique.push({ ...item, rank: unique.length + 1 });
  }

  return unique;
}

export function validateK(k: number): void {
  if (!Number.isInteger(k) || k <= 0) {
    throw new Error(`Invalid k: expected a positive integer, received ${k}.`);
  }
}

export function recallAtK(
  relevant: Set<string>,
  retrieved: RankedItem[],
  k: number,
): number {
  validateK(k);
  if (relevant.size === 0) {
    throw new Error("Cannot calculate Recall@k with no relevant documents.");
  }

  const relevantRetrieved = retrieved
    .slice(0, k)
    .filter((item) => relevant.has(item.documentId)).length;

  return relevantRetrieved / relevant.size;
}

export function precisionAtK(
  relevant: Set<string>,
  retrieved: RankedItem[],
  k: number,
): number {
  validateK(k);

  const relevantRetrieved = retrieved
    .slice(0, k)
    .filter((item) => relevant.has(item.documentId)).length;

  return relevantRetrieved / k;
}

export function reciprocalRank(
  relevant: Set<string>,
  retrieved: RankedItem[],
): number {
  const firstRelevant = retrieved.find((item) => relevant.has(item.documentId));
  return firstRelevant ? 1 / firstRelevant.rank : 0;
}

/** Graded nDCG: gain is 2^grade - 1 and discount is log2(position + 1). */
export function ndcgAtK(grades: Record<string, number>, retrieved: RankedItem[], k: number): number | null {
  validateK(k);
  const gain = (grade: number) => Math.pow(2, grade) - 1;
  const dcg = retrieved.slice(0, k).reduce((sum, item, index) => {
    const grade = grades[item.documentId] ?? 0;
    if (!Number.isFinite(grade) || grade < 0) throw new Error(`Invalid relevance grade for ${item.documentId}.`);
    return sum + gain(grade) / Math.log2(index + 2);
  }, 0);
  const ideal = Object.values(grades).map((grade) => {
    if (!Number.isFinite(grade) || grade < 0) throw new Error("Relevance grades must be finite, non-negative numbers.");
    return grade;
  }).sort((a, b) => b - a).slice(0, k);
  const idcg = ideal.reduce((sum, grade, index) => sum + gain(grade) / Math.log2(index + 2), 0);
  return idcg === 0 ? null : dcg / idcg;
}
