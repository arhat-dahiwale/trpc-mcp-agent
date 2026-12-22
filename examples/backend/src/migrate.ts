/**
 * Apply all migrations: Better Auth's own tables first (its migrator), then
 * the app tables (Drizzle Kit SQL in ./drizzle).
 */

import { resolve } from "node:path";
import { getMigrations } from "better-auth/db/migration";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { auth } from "./auth.js";
import { db, pool } from "./db/client.js";

export async function runMigrations(): Promise<void> {
  const { runMigrations: runAuth } = await getMigrations(auth.options);
  await runAuth();
  await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../drizzle") });
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  await runMigrations();
  await pool.end();
  console.warn("[migrate] done");
}
