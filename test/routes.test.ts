import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { places, reviews, runs } from "../database/schema";
import { createApp } from "../src/app";
import type { Db } from "../src/db/client";
import type { ScrapeResult } from "../src/scraper/places";
import { resetDb, testEnv } from "./helpers";

const fakeScrape = async (): Promise<ScrapeResult> => ({
  place: {
    cid: "8940768362772546719",
    name: "Route Place",
    rating: 4.2,
    totalReviews: 321,
  },
  reviews: [
    {
      reviewId: "rv1",
      author: "Budi",
      avatar: "https://example.com/a.jpg",
      rating: 5,
      url: "https://www.google.com/maps/reviews/data=rv1",
      text: "mantap",
      postedAt: "2026-02-02",
      relativeDate: "a week ago",
      photos: [],
      videos: [],
      ownerResponse: null,
    },
  ],
});

const app = createApp({ scrape: fakeScrape });
const call = (path: string, init: RequestInit = {}) => app.request(path, init, testEnv);

const adminHeaders = () => ({
  "content-type": "application/json",
  "x-admin-key": testEnv.ADMIN_KEY,
});

describe("admin routes", () => {
  let db: Db;

  beforeEach(async () => {
    db = await resetDb();
  });

  it("401 without the admin key", async () => {
    const res = await call("/admin/places");
    expect(res.status).toBe(401);
  });

  it("400 without a cid", async () => {
    const res = await call("/admin/places", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ label: "nope" }),
    });
    expect(res.status).toBe(400);
  });

  it("400 for a cid that is not decimal", async () => {
    const res = await call("/admin/places", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ cid: "ChIJnotacomment" }),
    });
    expect(res.status).toBe(400);
  });

  it("registers a place and scrapes immediately", async () => {
    const res = await call("/admin/places", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ cid: "8940768362772546719", label: "Test" }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as any;
    expect(body.place.name).toBe("Route Place");
    expect(body.place.status).toBe("ready");
    expect(body.place.place_id).toBeUndefined();
    expect(body.reviews).toBe(1);
  });

  it("returns 200 for a duplicate registration and does not re-scrape", async () => {
    let calls = 0;
    const app2 = createApp({
      scrape: async () => {
        calls++;
        return fakeScrape();
      },
    });
    const register = () =>
      app2.request(
        "/admin/places",
        {
          method: "POST",
          headers: adminHeaders(),
          body: JSON.stringify({ cid: "1234567890" }),
        },
        testEnv,
      );

    const first = await register();
    const second = await register();
    expect(first.status).toBe(201);
    expect(second.status, await second.clone().text()).toBe(200);
    expect(calls).toBe(1);
  });

  it("deletes a place together with its reviews and runs", async () => {
    const created = await call("/admin/places", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ cid: "5555555555" }),
    });
    const { place } = (await created.json()) as any;

    expect(await db.select().from(reviews).where(eq(reviews.placeId, place.id))).toHaveLength(1);
    expect(await db.select().from(runs).where(eq(runs.placeId, place.id))).toHaveLength(1);

    const del = await call(`/admin/places/${place.id}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
    expect(del.status).toBe(204);

    expect(await db.select().from(reviews).where(eq(reviews.placeId, place.id))).toHaveLength(0);
    expect(await db.select().from(runs).where(eq(runs.placeId, place.id))).toHaveLength(0);
    expect(await db.select().from(places).where(eq(places.id, place.id))).toHaveLength(0);

    const gone = await call("/v1/places/5555555555");
    expect(gone.status).toBe(404);
  });
});

describe("public route", () => {
  let db: Db;

  beforeEach(async () => {
    db = await resetDb();
  });

  it("serves fresh data after a refresh even when the old response was cached", async () => {
    let author = "Old Reviewer";
    const mutableScrape = async (): Promise<ScrapeResult> => ({
      place: {
        cid: "8888888888",
        name: "Cache Place",
        rating: 4.4,
        totalReviews: 10,
      },
      reviews: [
        {
          reviewId: "cache-review",
          author,
          avatar: null,
          rating: 5,
          url: null,
          text: "review text",
          postedAt: "2026-02-02",
          relativeDate: "a week ago",
          photos: [],
          videos: [],
          ownerResponse: null,
        },
      ],
    });

    const cacheApp = createApp({ scrape: mutableScrape });
    const register = await cacheApp.request(
      "/admin/places",
      {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify({ cid: "8888888888" }),
      },
      testEnv,
    );
    expect(register.status, await register.clone().text()).toBe(201);

    const first = await cacheApp.request("/v1/places/8888888888", {}, testEnv);
    expect(first.status).toBe(200);
    expect(((await first.json()) as any).reviews[0].author).toBe("Old Reviewer");

    // Write around the API: a cache hit must still serve the old copy.
    await db.update(reviews).set({ author: "DB Writer" }).where(eq(reviews.reviewId, "cache-review"));
    const cached = await cacheApp.request("/v1/places/8888888888", {}, testEnv);
    expect(((await cached.json()) as any).reviews[0].author).toBe("Old Reviewer");

    author = "New Reviewer";
    const refreshed = await cacheApp.request(
      "/admin/places/8888888888/refresh",
      { method: "POST", headers: adminHeaders() },
      testEnv,
    );
    expect(refreshed.status, await refreshed.clone().text()).toBe(200);

    const second = await cacheApp.request("/v1/places/8888888888", {}, testEnv);
    expect(second.status).toBe(200);
    expect(((await second.json()) as any).reviews[0].author).toBe("New Reviewer");
  });

  it("returns 404 for an unknown identifier", async () => {
    const res = await call("/v1/places/doesnotexist");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("serves a registered place by cid", async () => {
    const reg = await call("/admin/places", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ cid: "7777777777" }),
    });
    expect(reg.status, await reg.clone().text()).toBe(201);

    const byCid = await call("/v1/places/7777777777");
    expect(byCid.status).toBe(200);
    expect(byCid.headers.get("access-control-allow-origin")).toBe("*");
    expect(byCid.headers.get("cache-control")).toBe(
      "public, max-age=43200, s-maxage=604800",
    );
    const body = (await byCid.json()) as any;
    expect(body.place.cid).toBe("7777777777");
    expect(body.place.place_id).toBeUndefined();
    expect(body.place.name).toBe("Route Place");
    expect(body.place.rating).toBe(4.2);
    expect(body.reviews).toHaveLength(1);
    expect(body.reviews[0].text).toBe("mantap");
    expect(body.reviews[0].url).toBe("https://www.google.com/maps/reviews/data=rv1");
  });

  it("honors the limit query param, default 20 and cap 100", async () => {
    const id = crypto.randomUUID();
    const now = "2026-01-01T00:00:00.000Z";

    await db.insert(places).values({
      id,
      cid: "1111222233",
      name: "Many Reviews",
      rating: 4.5,
      totalReviews: 40,
      status: "ready",
      createdAt: now,
      updatedAt: now,
    });

    const reviewRows = Array.from({ length: 40 }, (_, i) => ({
      placeId: id,
      reviewId: `rv-${i}`,
      author: `a${i}`,
      avatarUrl: null,
      rating: 5 - Math.floor(i / 10),
      url: null,
      text: `t${i}`,
      postedAt: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
      relativeDate: "x",
      photos: "[]",
      videos: "[]",
      ownerResponse: null,
      fetchedAt: now,
    }));
    // D1 caps bound parameters per query at 100, and each row binds 13.
    for (let i = 0; i < reviewRows.length; i += 7) {
      await db.insert(reviews).values(reviewRows.slice(i, i + 7));
    }

    const def = await call("/v1/places/1111222233");
    expect(def.status).toBe(200);
    expect(((await def.json()) as any).reviews).toHaveLength(20);

    const five = await call("/v1/places/1111222233?limit=5");
    expect(((await five.json()) as any).reviews).toHaveLength(5);

    const all = await call("/v1/places/1111222233?limit=999");
    const allBody = (await all.json()) as any;
    expect(allBody.reviews).toHaveLength(40);
    expect(allBody.reviews.map((r: any) => r.rating)).toEqual([
      ...Array(10).fill(5),
      ...Array(10).fill(4),
      ...Array(10).fill(3),
      ...Array(10).fill(2),
    ]);
  });

  it("does not serve or scrape an unregistered id", async () => {
    const res = await call("/v1/places/9999999999");
    expect(res.status).toBe(404);
  });
});
