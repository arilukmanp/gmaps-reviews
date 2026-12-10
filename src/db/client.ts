import { drizzle } from "drizzle-orm/d1";
import { schema } from "../../database/schema";

// Never build this at module scope: in local dev the env binding does not
// exist at import time.
export function getDb(database: D1Database) {
  return drizzle(database, { schema });
}

export type Db = ReturnType<typeof getDb>;
