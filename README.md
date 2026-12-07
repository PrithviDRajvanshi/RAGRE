# RAGRE (RAG Reliability Engine)

Minimal TypeScript scaffold for a local SciFact retrieval benchmark project.

## Setup

1. Start PostgreSQL with pgvector: `docker compose up -d`
2. Copy `.env.example` to `.env`.
3. Install dependencies: `npm install`
4. Check the database: `npm run db:check`
5. Run the tests: `npm test`

## Run it

1. Start PostgreSQL with pgvector: `docker compose up -d`
2. Set `DATABASE_URL` in `.env` (copy `.env.example`).
3. Install dependencies: `npm install` and `npm install --prefix frontend`.
4. Apply migrations: `npm run db:migrate`
5. Download the pinned SciFact inputs: `npm run data:download`
6. Import corpus, queries, and qrels: `npm run data:import`
7. Generate local document embeddings: `npm run embed -- --model Xenova/all-MiniLM-L6-v2`
8. Start the API in one terminal: `npm run api` (port 3001).
9. Start the UI in another terminal: `npm run ui` (Vite proxies `/api` to port 3001).

The first embedding run downloads the model and may take several minutes. To produce a CLI benchmark report separately, use `npm run benchmark -- --label baseline --model Xenova/all-MiniLM-L6-v2 --topK 10 --ks 1,5,10`.
