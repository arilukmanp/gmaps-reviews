import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import type { ScrapeResult } from "../src/scraper/places";
import { resetDb, testEnv } from "./helpers";

const fakeScrape = async (): Promise<ScrapeResult> => ({
  place: {
    cid: "0xabc:0xdef",
    placeId: "ChIJrouteplace1",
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
  beforeEach(async () => {
    await resetDb();
  });

  it("401 without the admin key", async () => {
    const res = await call("/admin/places");
    expect(res.status).toBe(401);
  });

  it("400 without an identifier", async () => {
    const res = await call("/admin/places", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ label: "nope" }),
    });
    expect(res.status).toBe(400);
  });

  it("registers a place and scrapes immediately", async () => {
    const res = await call("/admin/places", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ cid: "2006223698496960123", label: "Test" }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as any;
    expect(body.place.name).toBe("Route Place");
    expect(body.place.status).toBe("ready");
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

  it("deletes a place", async () => {
    const created = await call("/admin/places", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ cid: "5555555555" }),
    });
    const { place } = (await created.json()) as any;

    const del = await call(`/admin/places/${place.id}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
    expect(del.status).toBe(204);

    const gone = await call(`/v1/places/5555555555`);
    expect(gone.status).toBe(404);
  });
});

describe("public route", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("returns 404 for an unknown identifier", async () => {
    const res = await call("/v1/places/doesnotexist");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("serves a registered place by cid and by place_id", async () => {
    const reg = await call("/admin/places", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ cid: "7777777777" }),
    });
    expect(reg.status, await reg.clone().text()).toBe(201);

    const byCid = await call("/v1/places/7777777777");
    expect(byCid.status).toBe(200);
    const body = (await byCid.json()) as any;
    expect(body.place.name).toBe("Route Place");
    expect(body.place.rating).toBe(4.2);
    expect(body.reviews).toHaveLength(1);
    expect(body.reviews[0].text).toBe("mantap");
    expect(body.reviews[0].url).toBe("https://www.google.com/maps/reviews/data=rv1");
  });

  it("serves a registered place by place_id", async () => {
    const reg = await call("/admin/places", {
      method: "POST",
      headers: adminHeaders(),
      body: JSON.stringify({ place_id: "ChIJregistered1" }),
    });
    expect(reg.status, await reg.clone().text()).toBe(201);

    const res = await call("/v1/places/ChIJregistered1");
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.place.name).toBe("Route Place");
  });

  it("does not serve or scrape an unregistered id", async () => {
    const res = await call("/v1/places/9999999999");
    expect(res.status).toBe(404);
  });
});
