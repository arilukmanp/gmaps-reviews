import { env } from "cloudflare:workers";
import migration from "../migrations/0000_open_groot.sql?raw";
import { getDb } from "../src/db/client";
import type { Env } from "../src/env";

const bindings = env as unknown as Env;

export const testEnv = bindings;

// D1 exec splits on newlines, so run each statement individually.
export async function resetDb() {
  for (const table of ["reviews", "runs", "places"]) {
    await bindings.DB.prepare(`DROP TABLE IF EXISTS ${table}`).run();
  }
  for (const block of migration.split("--> statement-breakpoint")) {
    const statement = block.trim();
    if (statement) await bindings.DB.prepare(statement).run();
  }
  return getDb(bindings.DB);
}
