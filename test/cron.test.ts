import { beforeEach, describe, expect, it } from "vitest";
import { places, runs } from "../database/schema";
import { runCron } from "../src/cron";
import type { ScrapeResult } from "../src/scraper/places";
import { resetDb, testEnv } from "./helpers";
import type { Db } from "../src/db/client";

const ok = (name: string): ScrapeResult => ({
  place: { cid: `0x1:0x${name}`, placeId: null, name, rating: 4, totalReviews: 10 },
  reviews: [
    {
      reviewId: `r-${name}`,
      author: "x",
      avatar: null,
      rating: 4,
      url: null,
      text: "ok",
      postedAt: "2026-01-01",
      relativeDate: "a day ago",
      photos: [],
      videos: [],
      ownerResponse: null,
    },
  ],
});

describe("runCron", () => {
  let db: Db;

  beforeEach(async () => {
    db = await resetDb();
    for (const name of ["a", "b", "c"]) {
      await db.insert(places).values({
        id: crypto.randomUUID(),
        cid: `cid-${name}`,
        label: name,
        status: "pending",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
    }
  });

  it("refreshes every place, continuing after a failure", async () => {
    const report = await runCron(testEnv, {
      sleepMs: 0,
      scrape: async (_env, input) => {
        if (input.cid === "cid-b") throw new Error("boom");
        return ok(String(input.cid));
      },
    });

    expect(report.total).toBe(3);
    expect(report.success).toBe(2);
    expect(report.error).toBe(1);

    const runRows = await db.select().from(runs);
    expect(runRows).toHaveLength(3);
    expect(runRows.filter((r) => r.status === "error")).toHaveLength(1);
    expect(runRows.every((r) => r.trigger === "cron")).toBe(true);
  });
});
