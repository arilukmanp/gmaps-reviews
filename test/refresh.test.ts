import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { places, reviews, runs } from "../database/schema";
import type { ScrapeResult } from "../src/scraper/places";
import { refreshPlace } from "../src/services/refresh";
import { resetDb, testEnv } from "./helpers";
import type { Db } from "../src/db/client";

const scraped: ScrapeResult = {
  place: {
    cid: "0x1:0x2",
    placeId: "ChIJtestplace01",
    name: "Test Place",
    rating: 4.5,
    totalReviews: 1200,
  },
  reviews: [
    {
      reviewId: "r1",
      author: "Ana",
      avatar: null,
      rating: 5,
      url: "https://www.google.com/maps/reviews/data=review-1",
      text: "great",
      postedAt: "2026-01-01",
      relativeDate: "a month ago",
      photos: ["https://example.com/p.jpg"],
      videos: [{ thumbnail: "https://example.com/t.jpg", url: "https://example.com/v.mp4" }],
      ownerResponse: null,
    },
  ],
};

describe("refreshPlace", () => {
  let db: Db;

  beforeEach(async () => {
    db = await resetDb();
  });

  async function seedPlace(id = crypto.randomUUID()) {
    await db.insert(places).values({
      id,
      cid: `123${id.slice(0, 6)}`,
      status: "pending",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const rows = await db.select().from(places).where(eq(places.id, id)).limit(1);
    return rows[0];
  }

  it("stores reviews, updates the place and writes a success run", async () => {
    const place = await seedPlace();
    const outcome = await refreshPlace({ db, env: testEnv, scrape: async () => scraped }, place, "admin");

    expect(outcome).toEqual({ status: "success", reviews: 1 });

    const after = (await db.select().from(places).where(eq(places.id, place.id)))[0];
    expect(after.status).toBe("ready");
    expect(after.name).toBe("Test Place");
    expect(after.rating).toBe(4.5);
    expect(after.totalReviews).toBe(1200);
    expect(after.lastFetchedAt).toBeTruthy();

    const stored = await db.select().from(reviews).where(eq(reviews.placeId, place.id));
    expect(stored).toHaveLength(1);
    expect(JSON.parse(stored[0].videos)).toHaveLength(1);

    const runRows = await db.select().from(runs).where(eq(runs.placeId, place.id));
    expect(runRows).toHaveLength(1);
    expect(runRows[0].status).toBe("success");
    expect(runRows[0].trigger).toBe("admin");
  });

  it("stores a place that has no reviews and no rating", async () => {
    const place = await seedPlace();
    const outcome = await refreshPlace(
      {
        db,
        env: testEnv,
        scrape: async () => ({
          place: {
            cid: "0x1:0x2",
            placeId: null,
            name: "Brand New Place",
            rating: null,
            totalReviews: null,
          },
          reviews: [],
        }),
      },
      place,
      "admin",
    );

    expect(outcome).toEqual({ status: "success", reviews: 0 });

    const after = (await db.select().from(places).where(eq(places.id, place.id)))[0];
    expect(after.status).toBe("ready");
    expect(after.name).toBe("Brand New Place");
    expect(after.rating).toBeNull();
    expect(after.totalReviews).toBeNull();
    expect(await db.select().from(reviews).where(eq(reviews.placeId, place.id))).toHaveLength(0);
  });

  it("keeps previous reviews when a refresh fails", async () => {
    const place = await seedPlace();
    await refreshPlace({ db, env: testEnv, scrape: async () => scraped }, place, "cron");

    const outcome = await refreshPlace(
      {
        db,
        env: testEnv,
        scrape: async () => {
          throw new Error("blocked by Google");
        },
      },
      place,
      "cron",
    );

    expect(outcome.status).toBe("error");
    expect(outcome.error).toContain("blocked");

    const stored = await db.select().from(reviews).where(eq(reviews.placeId, place.id));
    expect(stored).toHaveLength(1);

    const after = (await db.select().from(places).where(eq(places.id, place.id)))[0];
    expect(after.status).toBe("error");
    expect(after.lastError).toContain("blocked");

    const runRows = await db.select().from(runs).where(eq(runs.placeId, place.id));
    expect(runRows.map((r) => r.status).sort()).toEqual(["error", "success"]);
  });
});
