# RAGRE v1 SciFact Comparison

This report records the aggregate measurements and Claim 1 retrieval trace for MiniLM L6 and L12 on the SciFact test benchmark. Measured on a Windows laptop with local PostgreSQL/pgvector, 300 SciFact test claims, 5,183 abstracts, top-k 10, one run per model.

## Configuration

| Field | Value |
| --- | --- |
| Dataset | SciFact test (BEIR distribution) |
| Retrieval | Dense retrieval with local MiniLM embeddings |
| Models | MiniLM L6 and MiniLM L12 |
| Per-run experiment IDs | Not supplied |
| Hardware and timing setup | Windows laptop; local PostgreSQL/pgvector; one run per model |

## Results

| Metric | MiniLM L6 | MiniLM L12 |
| --- | ---: | ---: |
| nDCG@10 | 0.6539 | 0.6562 |
| MRR | 0.6068 | 0.6131 |
| Recall@1 | 0.4772 | 0.4981 |
| Recall@5 | 0.7428 | 0.7294 |
| Recall@10 | 0.8081 | 0.8079 |
| p50 latency (ms) | 12 | 17 |
| p95 latency (ms) | 18 | 35 |

**Verdict: no meaningful quality gain, higher latency.** L12 has small increases in nDCG@10, MRR, and Recall@1; L6 has higher Recall@5, and Recall@10 is nearly the same. L12 has higher measured p50 and p95 latency. No significance test or repeated-run variation was supplied, so this is a descriptive comparison.

Claim by claim, L12 improved 55 claims, regressed 51, and left 194 unchanged, so near-identical averages hide movement in both directions.

## Claim 1 failure inspection

Claim 1 is **“0-dimensional biomaterials show inductive properties.”** The answer key has one relevant abstract: **31715818, “New opportunities: the use of nanotechnologies to manipulate and track stem cells.”**

| Evidence | MiniLM L6 | MiniLM L12 |
| --- | --- | --- |
| First relevant rank | 3 | 5 |
| Reciprocal rank | 0.3333 | 0.2 |
| Ranked document IDs | 29638116, 4346436, **31715818** | 4346436, 17388232, 927561, 40212412, **31715818** |
| Relevant document in top 5 / top 10 | Yes / Yes | Yes / Yes |

Document **4346436, “Nonlinear Elasticity in Biological Gels,”** is not in the answer key. L6 ranked it second and L12 ranked it first. Because the sole relevant abstract appears within the top five for both models, Recall@5 and Recall@10 are unaffected for this claim. The lower placement with L12 reduces RR from 0.3333 to 0.2 and affects rank-sensitive scores such as nDCG@1.

**Hypothesis, not yet verified by reading the abstracts:** “0-dimensional biomaterials” is specialist wording without terms such as “nano” or “stem cells.” Topic-level embedding similarity may favor a loosely related biomaterials paper. Verify this explanation against the source abstracts before treating it as a cause.

## Scope

SciFact results only; not evidence for other corpora. These measurements are from one run per model on a Windows laptop using local PostgreSQL/pgvector and should not be generalized beyond this comparison.

## Data source

The dataset files were the BEIR-format SciFact files from Hugging Face `mteb/scifact`: `corpus.jsonl`, `queries.jsonl`, and `qrels/test.tsv`. Their SHA-256 hashes are recorded in `data/scifact/manifest.json`.
