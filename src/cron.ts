import { places } from "../database/schema";
import { getDb } from "./db/client";
import type { Env } from "./env";
import { refreshPlace, type RefreshOutcome, type ScrapeFn } from "./services/refresh";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface CronOptions {
  scrape?: ScrapeFn;
  sleepMs?: number;
  now?: () => Date;
}

export interface CronReport {
  total: number;
  success: number;
  error: number;
  results: { id: string; name: string | null; outcome: RefreshOutcome }[];
}

export async function runCron(env: Env, options: CronOptions = {}): Promise<CronReport> {
  const db = getDb(env.DB);
  const all = await db.select().from(places);

  const report: CronReport = { total: all.length, success: 0, error: 0, results: [] };

  for (let i = 0; i < all.length; i++) {
    const place = all[i];
    if (i > 0) await sleep(options.sleepMs ?? 25_000);

    const outcome = await refreshPlace(
      { db, env, scrape: options.scrape, now: options.now },
      place,
      "cron",
    );
    report.results.push({ id: place.id, name: place.name, outcome });
    if (outcome.status === "success") report.success++;
    else report.error++;
  }

  return report;
}
