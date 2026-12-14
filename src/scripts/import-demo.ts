import { readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "../db/connection.js";

async function main() {
  const seedPath = path.resolve(process.cwd(), "data", "demo-seed.sql");
  const sql = await readFile(seedPath, "utf8");
  const client = await pool.connect();
  try {
    await client.query(sql);
    console.log(`Imported demo seed from ${seedPath}.`);
  } finally {
    client.release();
  }
}

main().catch(error => { console.error("Demo import failed:", error); process.exitCode = 1; }).finally(() => pool.end());
