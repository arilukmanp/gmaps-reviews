import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { reviews } from "../../database/schema";
import type { ReviewRow } from "../../database/schema";
import { getDb } from "../db/client";
import type { Env } from "../env";
import { findPlace } from "../services/register";

function serializeReview(row: ReviewRow) {
  return {
    author: row.author,
    avatar: row.avatarUrl,
    rating: row.rating,
    url: row.url,
    text: row.text,
    date: row.postedAt,
    relative_date: row.relativeDate,
    photos: JSON.parse(row.photos) as string[],
    videos: JSON.parse(row.videos) as { thumbnail: string | null; url: string }[],
    owner_response: row.ownerResponse,
  };
}

export function publicRoutes() {
  const app = new Hono<{ Bindings: Env }>();

  app.get("/places/:id", async (c) => {
    const db = getDb(c.env.DB);
    const place = await findPlace(db, c.req.param("id"));
    if (!place) return c.json({ error: "not_found" }, 404);

    const body = {
      place: {
        place_id: place.placeId,
        cid: place.cid,
        name: place.name,
        rating: place.rating,
        total_reviews: place.totalReviews,
        status: place.status,
        fetched_at: place.lastFetchedAt,
      },
      reviews:
        place.status === "ready"
          ? (await db.select().from(reviews).where(eq(reviews.placeId, place.id))).map(
              serializeReview,
            )
          : [],
    };

    const ttl = Number(c.env.CACHE_TTL ?? 21600);
    const cache = (caches as unknown as { default?: Cache }).default;
    const cacheKey = new Request(new URL(c.req.url).toString(), { method: "GET" });

    if (cache) {
      const hit = await cache.match(cacheKey).catch(() => undefined);
      if (hit) return hit;
    }

    const response = c.json(body, 200, {
      "Cache-Control": `public, max-age=${Number.isFinite(ttl) ? ttl : 21600}`,
    });

    if (cache) {
      const put = cache.put(cacheKey, response.clone());
      try {
        c.executionCtx.waitUntil(put);
      } catch {
        await put.catch(() => {});
      }
    }

    return response;
  });

  return app;
}
