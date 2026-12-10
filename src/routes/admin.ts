import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { places } from "../../database/schema";
import type { PlaceRow } from "../../database/schema";
import { getDb } from "../db/client";
import type { Env } from "../env";
import { requireAdmin } from "../middleware/admin-auth";
import { refreshPlace, type ScrapeFn } from "../services/refresh";
import { findPlace, registerPlace } from "../services/register";

const registerBody = z
  .object({
    place_id: z.string().trim().min(6).optional(),
    cid: z.string().trim().regex(/^\d+$/).optional(),
    label: z.string().trim().max(120).optional(),
  })
  .refine((v) => Boolean(v.place_id || v.cid), {
    message: "place_id or cid is required",
  });

export function serializePlace(place: PlaceRow) {
  return {
    id: place.id,
    place_id: place.placeId,
    cid: place.cid,
    label: place.label,
    name: place.name,
    rating: place.rating,
    total_reviews: place.totalReviews,
    status: place.status,
    last_fetched_at: place.lastFetchedAt,
    last_error: place.lastError,
    created_at: place.createdAt,
    updated_at: place.updatedAt,
  };
}

export function adminRoutes(deps: { scrape?: ScrapeFn } = {}) {
  const app = new Hono<{ Bindings: Env }>();
  app.use("*", requireAdmin);

  app.post("/places", async (c) => {
    const parsed = registerBody.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) {
      return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    }

    const db = getDb(c.env.DB);
    const outcome = await registerPlace(
      { db, env: c.env, scrape: deps.scrape },
      {
        placeId: parsed.data.place_id,
        cid: parsed.data.cid,
        label: parsed.data.label,
      },
    );

    const status = !outcome.created ? 200 : outcome.error ? 502 : 201;
    return c.json(
      {
        place: serializePlace(outcome.place),
        created: outcome.created,
        reviews: outcome.reviews,
        ...(outcome.error ? { error: outcome.error } : {}),
      },
      status,
    );
  });

  app.get("/places", async (c) => {
    const db = getDb(c.env.DB);
    const rows = await db.select().from(places);
    return c.json({ places: rows.map(serializePlace) });
  });

  app.post("/places/:id/refresh", async (c) => {
    const db = getDb(c.env.DB);
    const place = await findPlace(db, c.req.param("id"));
    if (!place) return c.json({ error: "not_found" }, 404);

    const outcome = await refreshPlace({ db, env: c.env, scrape: deps.scrape }, place, "refresh");
    const refreshed = await db.select().from(places).where(eq(places.id, place.id)).limit(1);

    return c.json(
      {
        place: serializePlace(refreshed[0] ?? place),
        reviews: outcome.reviews,
        ...(outcome.error ? { error: outcome.error } : {}),
      },
      outcome.status === "success" ? 200 : 502,
    );
  });

  app.delete("/places/:id", async (c) => {
    const db = getDb(c.env.DB);
    const place = await findPlace(db, c.req.param("id"));
    if (!place) return c.json({ error: "not_found" }, 404);
    await db.delete(places).where(eq(places.id, place.id));
    return c.body(null, 204);
  });

  return app;
}
