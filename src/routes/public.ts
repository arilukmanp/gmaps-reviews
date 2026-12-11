import { Hono } from "hono";
import { cors } from "hono/cors";
import { eq, desc } from "drizzle-orm";
import { reviews } from "../../database/schema";
import type { ReviewRow } from "../../database/schema";
import { getDb } from "../db/client";
import type { Env } from "../env";
import { findPlace } from "../services/register";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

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

  // Read-only public data, meant to be fetched from client sites.
  app.use("*", cors());

  app.get("/places/:id", async (c) => {
    const db = getDb(c.env.DB);
    const place = await findPlace(db, c.req.param("id"));
    if (!place) return c.json({ error: "not_found" }, 404);

    const requested = Number(c.req.query("limit"));
    const limit = Math.min(
      Math.max(Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : DEFAULT_LIMIT, 1),
      MAX_LIMIT,
    );

    // The version in the key is the place's updated_at. A successful add,
    // refresh, or cron run writes a new timestamp, so the next request reads a
    // fresh key in every colo instead of the stale entry. Limit is part of the
    // key so each response shape caches on its own.
    const url = new URL(c.req.url);
    const cacheKey = new Request(
      `${url.origin}/v1/places/${encodeURIComponent(place.cid)}?v=${encodeURIComponent(place.updatedAt)}&limit=${limit}`,
      { method: "GET" },
    );

    const cache = (caches as unknown as { default?: Cache }).default;
    if (cache) {
      const hit = await cache.match(cacheKey).catch(() => undefined);
      if (hit) return hit;
    }

    const body = {
      place: {
        cid: place.cid,
        name: place.name,
        rating: place.rating,
        total_reviews: place.totalReviews,
        status: place.status,
        fetched_at: place.lastFetchedAt,
      },
      reviews:
        place.status === "ready"
          ? (
              await db
                .select()
                .from(reviews)
                .where(eq(reviews.placeId, place.id))
                .orderBy(desc(reviews.rating), desc(reviews.postedAt))
                .limit(limit)
            ).map(serializeReview)
          : [],
    };

    const ttl = (value: string | undefined, fallback: number) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
    };
    const edgeTtl = ttl(c.env.CACHE_TTL, 604800);
    const browserTtl = ttl(c.env.BROWSER_CACHE_TTL, 43200);
    const response = c.json(body, 200, {
      // Cloudflare (shared cache) uses s-maxage; browsers ignore it and use
      // max-age. That gives a long edge TTL with a short browser TTL.
      "Cache-Control": `public, max-age=${browserTtl}, s-maxage=${edgeTtl}`,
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
