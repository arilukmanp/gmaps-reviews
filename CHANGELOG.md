# Changelog

## 1.2.0 - 2026-12-11

### Changed

- The production D1 database has an explicit name, `gmaps-reviews-db-production`, following the `<project>-db-production` convention instead of Alchemy's generated `<app>-<stage>-<id>-<hash>` name.
- Database files now live under `database/`: `schema.ts`, `drizzle.config.ts`, `drizzle/` for drizzle-kit output, and `migrations/` for the flat SQL Alchemy applies.
- Deploy wiring moved to `infra/stack.ts`. Root `alchemy.run.ts` is a thin re-export so `alchemy dev` and `alchemy deploy` still resolve the stack.

## 1.1.0 - 2026-12-11

### Changed

- Public responses revalidate automatically after every add, refresh, or cron run. The cache key carries the place's `updated_at` version, so fresh data is used on the next request without a purge call.
- Edge caching is now 7 days (`s-maxage=604800`) and browser caching is 12 hours (`max-age=43200`). Both are configurable with `CACHE_TTL` and `BROWSER_CACHE_TTL`.

### Why

Ratings and reviews change slowly, and most traffic only needs the last stored copy. A long edge TTL keeps rebuilds rare and cuts D1 reads, while the 12-hour browser TTL stops client sites from calling the Worker on every page view. Revalidation still happens immediately after each add, refresh, or cron run through the versioned key, so the longer TTLs do not make the data stale. Fewer calls, less database work, and no browser minutes spent on reads.

## 1.0.0 - 2026-12-11

First release.

### What it does

- Registers any number of Google Maps places by decimal cid, with no Google API key.
- Refreshes every registered place on a schedule, twice a month by default, using Browser Run.
- Serves each place as public JSON: name, rating, total review count, and up to 100 text reviews with avatars, exact dates, permalinks, photos, and video links.
- Supports `?limit=` from 1 to 100, default 20. Reviews are sorted by rating, then date.
- Caches public responses at the edge for 6 hours, so reads never touch Google.
- Keeps the last good data when a scrape fails and records the failure.
- Exposes an admin API behind `X-Admin-Key`: add, list, refresh, and delete places. Deleting a place also deletes its reviews and runs.

### Stack

Cloudflare Workers, D1, Browser Run, Hono, Zod, Drizzle, Alchemy, Vitest.

### Upgrade note

The pre-release migrations were squashed into a single `0000` migration for this release. If you deployed a pre-release version, recreate the D1 database before deploying 1.0.0. The squashed migration will not apply over the old schema. After that, register your places again.

### License

MIT.
