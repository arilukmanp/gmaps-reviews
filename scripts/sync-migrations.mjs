// Copies drizzle-kit generated SQL into the flat ./migrations folder that
// Alchemy's D1 resource applies (no meta/_journal.json in there).
import { copyFileSync, mkdirSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const from = "database/drizzle";
const to = "database/migrations";

if (!existsSync(from)) {
  console.error(`No ${from}/ folder — run drizzle-kit generate first.`);
  process.exit(1);
}
mkdirSync(to, { recursive: true });

const files = readdirSync(from).filter((f) => f.endsWith(".sql")).sort();
if (files.length === 0) {
  console.error(`No .sql files in ${from}/.`);
  process.exit(1);
}

let drifted = 0;
for (const file of files) {
  const src = join(from, file);
  const dest = join(to, file);
  if (existsSync(dest) && readFileSync(dest, "utf8") !== readFileSync(src, "utf8")) {
    drifted++;
    console.warn(`drift: ${dest} already exists with different bytes (kept)`);
    continue;
  }
  copyFileSync(src, dest);
  console.log(`synced ${file}`);
}
console.log(`${files.length} migration file(s) synced to ${to}/`);
if (drifted > 0) console.warn(`${drifted} file(s) left untouched due to drift`);
