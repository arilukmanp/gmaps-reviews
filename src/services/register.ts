import { eq, or } from "drizzle-orm";
import { places } from "../../database/schema";
import type { PlaceRow } from "../../database/schema";
import type { Db } from "../db/client";
import type { Env } from "../env";
import { refreshPlace, type ScrapeFn } from "./refresh";

export interface RegisterContext {
  db: Db;
  env: Env;
  scrape?: ScrapeFn;
  now?: () => Date;
}

export interface RegisterInput {
  cid: string;
  label?: string;
}

export interface RegisterOutcome {
  place: PlaceRow;
  created: boolean;
  reviews: number;
  error?: string;
}

export async function findPlace(db: Db, id: string): Promise<PlaceRow | null> {
  const rows = await db
    .select()
    .from(places)
    .where(or(eq(places.id, id), eq(places.cid, id)))
    .limit(1);
  return rows[0] ?? null;
}

export async function registerPlace(
  ctx: RegisterContext,
  input: RegisterInput,
): Promise<RegisterOutcome> {
  const now = ctx.now ?? (() => new Date());
  const cid = input.cid.trim();

  const existingRows = await ctx.db.select().from(places).where(eq(places.cid, cid)).limit(1);
  if (existingRows[0]) {
    return { place: existingRows[0], created: false, reviews: 0 };
  }

  const timestamp = now().toISOString();
  const id = crypto.randomUUID();

  await ctx.db.insert(places).values({
    id,
    cid,
    label: input.label?.trim() || null,
    status: "pending",
    createdAt: timestamp,
    updatedAt: timestamp,
  });

  const inserted = await ctx.db.select().from(places).where(eq(places.id, id)).limit(1);
  const place = inserted[0];
  const outcome = await refreshPlace(ctx, place, "admin");

  const refreshed = await ctx.db.select().from(places).where(eq(places.id, id)).limit(1);
  return {
    place: refreshed[0] ?? place,
    created: true,
    reviews: outcome.reviews,
    ...(outcome.error ? { error: outcome.error } : {}),
  };
}
