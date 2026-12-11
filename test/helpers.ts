import { env } from "cloudflare:workers";
import { getDb } from "../src/db/client";
import type { Env } from "../src/env";

const bindings = env as unknown as Env;

export const testEnv = bindings;

// Every shipped migration, in filename order. `import.meta.glob` is provided by
// Vite at runtime; the cast keeps tsc happy without pulling vite/client types.
const modules = (
  import.meta as unknown as {
    glob: (
      pattern: string,
      options: { query: string; import: string; eager: boolean },
    ) => Record<string, string>;
  }
).glob("../database/migrations/*.sql", { query: "?raw", import: "default", eager: true });

const migrations = Object.entries(modules)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, sql]) => sql);

// D1 exec splits on newlines, so run each statement individually.
export async function resetDb() {
  for (const table of ["reviews", "runs", "places"]) {
    await bindings.DB.prepare(`DROP TABLE IF EXISTS ${table}`).run();
  }
  for (const migration of migrations) {
    for (const block of migration.split("--> statement-breakpoint")) {
      const statement = block.trim();
      if (statement) await bindings.DB.prepare(statement).run();
    }
  }
  return getDb(bindings.DB);
}
