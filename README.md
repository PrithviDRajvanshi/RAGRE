# RAGRE v1 — RAG Reliability Engine

RAGRE v1 is a local benchmark and inspection tool for dense retrieval on the BEIR SciFact test split. It imports SciFact's corpus, claims, and relevance judgments; embeds the abstracts with a local MiniLM model; runs repeatable retrieval experiments; reports standard ranking metrics and latency; and lets you inspect individual queries and compare runs. The v1 results below compare two embedding model configurations on this benchmark only.

## What it does — and does not do

RAGRE helps a developer measure whether relevant SciFact documents appear near the top of a ranked retrieval list, compare two compatible runs, and inspect the ranked documents and missed relevant documents for a query. Run configuration and results are stored in PostgreSQL with pgvector.

RAGRE v1 is not a chatbot, does not generate or evaluate answers, and does not establish that a retriever will perform similarly on another corpus. It does not yet provide keyword or hybrid search, reranking, automatic regression thresholds, broad dataset administration, or production monitoring.

## v1 results

Measured on a Windows laptop with local PostgreSQL/pgvector, 300 SciFact test claims, 5,183 abstracts, top-k 10, one reported run per model; L6 was repeated three times with identical quality metrics.

| Metric | MiniLM L6 | MiniLM L12 |
| --- | ---: | ---: |
| nDCG@10 | 0.6539 | 0.6562 |
| MRR | 0.6068 | 0.6131 |
| Recall@1 | 0.4772 | 0.4981 |
| Recall@5 | 0.7428 | 0.7294 |
| Recall@10 | 0.8081 | 0.8079 |
| p50 latency (ms) | 12 | 17 |
| p95 latency (ms) | 18 | 35 |

**Verdict: no meaningful quality gain, higher latency.** L12 is slightly higher on nDCG@10, MRR, and Recall@1, while L6 is higher on Recall@5 and effectively tied on Recall@10. The measured latency is higher for L12 at both percentiles. These results are SciFact-only; they are not evidence about other corpora, workloads, hardware, or retrieval systems.

Claim by claim, L12 improved 55 claims, regressed 51, and left 194 unchanged, so near-identical averages hide movement in both directions.

## Claim 1 failure case study

Claim 1 is **“0-dimensional biomaterials show inductive properties.”** Its answer key contains one relevant abstract: **31715818, “New opportunities: the use of nanotechnologies to manipulate and track stem cells.”**

| Model | First relevant rank | RR | Ranked documents |
| --- | ---: | ---: | --- |
| MiniLM L6 | 3 | 0.3333 | 29638116, 4346436, **31715818** |
| MiniLM L12 | 5 | 0.2 | 4346436, 17388232, 927561, 40212412, **31715818** |

Document **4346436, “Nonlinear Elasticity in Biological Gels,”** is not in the answer key. L6 placed it second; L12 placed it first. Both models still retrieved the relevant abstract within the top five, so Recall@5 and Recall@10 were unaffected for this claim. The miss at rank 1 affects rank-sensitive scores such as RR and nDCG@1; L12 ranked the relevant abstract lower than L6, with RR decreasing from 0.3333 to 0.2.

**Hypothesis, not yet verified by reading the abstracts:** the specialist wording “0-dimensional biomaterials” does not include terms such as “nano” or “stem cells.” Topic-level embedding similarity may therefore favor a loosely related biomaterials paper. This explanation needs confirmation against the source abstracts.

## How it works

1. Load the SciFact corpus, test queries, and qrels.
2. Import the abstracts, claims, and relevance labels into PostgreSQL.
3. Generate local 384-dimensional MiniLM embeddings for the abstracts.
4. Start an experiment with a label, supported embedding model, top-k, and metric cutoffs.
5. RAGRE retrieves ranked abstracts for each labeled query and stores per-query results, aggregate metrics, and latency.
6. Inspect weak queries and missed documents in the UI, then compare compatible runs.

## Architecture and folder map

The application is a TypeScript modular monolith. Express validates requests with Zod and calls the benchmark service; PostgreSQL/pgvector stores corpus data, vectors, experiments, and results. The React page calls the `/api/v1` endpoints through the Vite development proxy.

```text
src/
  api/                 Express routes and Zod request schemas
  data/                SciFact parsers and dataset selection
  db/                  PostgreSQL connection, repository, migrations
  embeddings/          Local MiniLM embedding provider and indexing
  evaluation/          Benchmark runner, evaluator, metric types
  experiments/         Shared experiment comparison logic
  retrieval/           Dense pgvector retriever
  scripts/             Database, dataset, embedding, and CLI commands
frontend/
  src/                 Single-page React UI and plain CSS
docs/
  images/              README screenshots
  sample-report.md     Aggregate comparison and Claim 1 case study
tests/                 Unit tests and small SciFact fixtures
```

## Screenshots

![Runs and aggregate metrics](docs/images/runs.png)

![Query detail and missed documents](docs/images/query-detail.png)

![Run comparison](docs/images/comparison.png)

![Claim-by-claim comparison](docs/images/comparison-claims.png)

55 claims improved, 51 regressed, 194 unchanged.

## Run it

Requirements: Node.js, npm, and Docker Compose. Set `DATABASE_URL` in `.env` using `.env.example` as a starting point. Install dependencies once with `npm install` and `npm install --prefix frontend`.

Start PostgreSQL, migrate the schema, and download the pinned SciFact data:

```powershell
docker compose up -d
npm run db:migrate
npm run data:download
```

If the official BEIR server times out, download `corpus.jsonl`, `queries.jsonl` and `qrels/test.tsv` from Hugging Face `mteb/scifact`, place them in `data/scifact/` (`qrels` in `data/scifact/qrels/`), and run `npm run data:download` again; it hashes local files instead of downloading.

Import the data, embed with both models, run each benchmark, then compare the resulting experiment IDs:

```powershell
npm run data:import
npm run embed -- --model Xenova/all-MiniLM-L6-v2
npm run embed -- --model Xenova/all-MiniLM-L12-v2
npm run benchmark -- --label l6 --model Xenova/all-MiniLM-L6-v2 --topK 10 --ks 1,5,10
npm run benchmark -- --label l12 --model Xenova/all-MiniLM-L12-v2 --topK 10 --ks 1,5,10
```

Compare the run IDs printed by those benchmark commands: `npm run compare -- <baselineId> <candidateId>`.

To inspect runs in the UI, start the API and UI in separate terminals with `npm run api` and `npm run ui`. The API listens on port 3001; Vite proxies `/api` requests to it.

## Live demo

Try the [RAGRE live demo](https://your-ragre-demo.example.com) (placeholder link; replace it with the deployed static site URL). The hosted site is a read-only view of saved v1 results on BEIR SciFact. The API may take a short time to wake on the first request; later requests should be faster.

For a demo database, prepare the saved results in a migrated source database with experiments labeled `baseline-v2` and `l12-v3`, then run `npm run demo:export`. This writes the ignored `data/demo-seed.sql` file with corpus document text omitted. Point `DATABASE_URL` at the demo database and run `npm run demo:import`; it runs migrations before applying the seed. Both commands can be rerun safely.

Configure these environment variables in the hosting dashboard (do not commit credentials):

- API: `DATABASE_URL` (Neon connection string, including `sslmode=require`), `DEMO_MODE=true`, and `CORS_ORIGIN` (comma-separated allowed frontend origins). Render supplies `PORT`.
- Static frontend: `VITE_API_URL` set to the API origin, such as `https://your-api.onrender.com`.

Background by React Bits, reactbits.dev. StaggeredMenu by React Bits, reactbits.dev.

## Limitations

- The reported comparison covers SciFact test only. SciFact is a scientific claim-verification dataset and does not represent every RAG workload.
- v1 evaluates retrieval, not generated answer correctness, faithfulness, citations, or end-to-end response quality.
- Dense retrieval uses local MiniLM embeddings and pgvector. It does not yet compare keyword, hybrid, or reranked retrieval.
- Latency depends on the machine, database, index state, and measurement setup; the reported values should not be generalized beyond their measurement conditions. Repeated L6 runs showed p50 latency between 8 and 12 ms, so small latency differences are within run-to-run noise; only L12's p95 (35 ms vs 18 ms) is a clear gap.
- There is no automatic regression threshold or CI quality gate in this release.

## Roadmap for v2

- Broader user selection of embedding models and datasets, with versioned dataset inputs.
- Keyword and hybrid retrieval alongside dense search.
- Configurable regression thresholds for compatible baseline and candidate runs.

## Dataset attribution and licenses

RAGRE uses the [SciFact dataset](https://github.com/allenai/scifact) distributed for scientific claim verification and the [BEIR benchmark](https://github.com/beir-cellar/beir) dataset/evaluation format. Please review the license and attribution requirements for SciFact, BEIR, and any downloaded artifacts before use or redistribution. Keep the upstream source, version, and checksums with local benchmark records.

## Data source

The dataset files were the BEIR-format SciFact files from Hugging Face `mteb/scifact`: `corpus.jsonl`, `queries.jsonl`, and `qrels/test.tsv`. Their SHA-256 hashes are recorded in `data/scifact/manifest.json`.

## License

RAGRE is released under the MIT License. See [LICENSE](LICENSE).
