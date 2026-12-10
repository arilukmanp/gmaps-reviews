import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

export const places = sqliteTable(
  "places",
  {
    id: text("id").primaryKey(),
    placeId: text("place_id").unique(),
    cid: text("cid").unique(),
    label: text("label"),
    name: text("name"),
    rating: real("rating"),
    totalReviews: integer("total_reviews"),
    status: text("status").notNull().default("pending"),
    lastFetchedAt: text("last_fetched_at"),
    lastError: text("last_error"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    check("places_key_check", sql`${t.placeId} is not null or ${t.cid} is not null`),
  ],
);

export const reviews = sqliteTable(
  "reviews",
  {
    placeId: text("place_id")
      .notNull()
      .references(() => places.id, { onDelete: "cascade" }),
    reviewId: text("review_id").notNull(),
    author: text("author"),
    avatarUrl: text("avatar_url"),
    rating: integer("rating"),
    url: text("url"),
    text: text("text").notNull(),
    postedAt: text("posted_at"),
    relativeDate: text("relative_date"),
    photos: text("photos").notNull().default("[]"),
    videos: text("videos").notNull().default("[]"),
    ownerResponse: text("owner_response"),
    fetchedAt: text("fetched_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.placeId, t.reviewId] }),
    index("reviews_place_id_idx").on(t.placeId),
  ],
);

export const runs = sqliteTable(
  "runs",
  {
    id: text("id").primaryKey(),
    placeId: text("place_id")
      .notNull()
      .references(() => places.id, { onDelete: "cascade" }),
    trigger: text("trigger").notNull(),
    status: text("status").notNull(),
    reviewsSaved: integer("reviews_saved"),
    error: text("error"),
    startedAt: text("started_at").notNull(),
    finishedAt: text("finished_at"),
  },
  (t) => [index("runs_place_id_idx").on(t.placeId)],
);

export const schema = { places, reviews, runs };
export type Schema = typeof schema;
export type PlaceRow = typeof places.$inferSelect;
export type NewPlace = typeof places.$inferInsert;
export type ReviewRow = typeof reviews.$inferSelect;
