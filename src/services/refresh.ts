import { eq } from "drizzle-orm";
import { places, reviews, runs } from "../../database/schema";
import type { PlaceRow } from "../../database/schema";
import type { Db } from "../db/client";
import type { Env } from "../env";
import { scrapePlace, type ScrapeResult } from "../scraper/places";

export type ScrapeFn = (
  env: Env,
  input: { placeId?: string | null; cid?: string | null },
) => Promise<ScrapeResult>;

export type Trigger = "admin" | "cron" | "refresh";

export interface RefreshContext {
  db: Db;
  env: Env;
  scrape?: ScrapeFn;
  now?: () => Date;
}

export interface RefreshOutcome {
  status: "success" | "error";
  reviews: number;
  error?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const defaultScrape: ScrapeFn = async (env, input) => {
  const mod = await import("../scraper/places");
  return mod.scrapePlace(env, input);
};

export async function refreshPlace(
  ctx: RefreshContext,
  place: PlaceRow,
  trigger: Trigger,
): Promise<RefreshOutcome> {
  const now = ctx.now ?? (() => new Date());
  const scrape = ctx.scrape ?? defaultScrape;
  const startedAt = now().toISOString();
  const runId = crypto.randomUUID();

  try {
    let result: ScrapeResult;
    try {
      result = await scrape(ctx.env, { placeId: place.placeId, cid: place.cid });
    } catch (err) {
      // Free-plan Browser Run allows 1 new browser per 20s.
      if (String(err).includes("429")) {
        await sleep(35_000);
        result = await scrape(ctx.env, { placeId: place.placeId, cid: place.cid });
      } else {
        throw err;
      }
    }

    const fetchedAt = now().toISOString();
    const rows = result.reviews.map((r) => ({
      placeId: place.id,
      reviewId: r.reviewId,
      author: r.author,
      avatarUrl: r.avatar,
      rating: r.rating,
      url: r.url,
      text: r.text,
      postedAt: r.postedAt,
      relativeDate: r.relativeDate,
      photos: JSON.stringify(r.photos),
      videos: JSON.stringify(r.videos),
      ownerResponse: r.ownerResponse,
      fetchedAt,
    }));

    // One atomic-ish batch: old reviews out, new reviews in.
    if (rows.length > 0) {
      await ctx.db.batch([
        ctx.db.delete(reviews).where(eq(reviews.placeId, place.id)),
        ...rows.map((row) => ctx.db.insert(reviews).values(row)),
      ] as never);
    } else {
      await ctx.db.delete(reviews).where(eq(reviews.placeId, place.id));
    }

    await ctx.db
      .update(places)
      .set({
        name: result.place.name,
        rating: result.place.rating,
        totalReviews: result.place.totalReviews,
        // Keep the identifier the admin registered; only fill gaps.
        cid: place.cid ?? result.place.cid,
        placeId: place.placeId ?? result.place.placeId,
        status: "ready",
        lastFetchedAt: fetchedAt,
        lastError: null,
        updatedAt: fetchedAt,
      })
      .where(eq(places.id, place.id));

    await ctx.db.insert(runs).values({
      id: runId,
      placeId: place.id,
      trigger,
      status: "success",
      reviewsSaved: rows.length,
      error: null,
      startedAt,
      finishedAt: now().toISOString(),
    });

    return { status: "success", reviews: rows.length };
  } catch (err) {
    const cause = (err as { cause?: { message?: string } })?.cause?.message;
    const message = `${err instanceof Error ? err.message : String(err)}${cause ? ` | ${cause}` : ""}`.slice(
      0,
      500,
    );
    const finishedAt = now().toISOString();

    await ctx.db
      .update(places)
      .set({ status: "error", lastError: message, updatedAt: finishedAt })
      .where(eq(places.id, place.id));

    await ctx.db.insert(runs).values({
      id: runId,
      placeId: place.id,
      trigger,
      status: "error",
      reviewsSaved: null,
      error: message,
      startedAt,
      finishedAt,
    });

    return { status: "error", reviews: 0, error: message };
  }
}
