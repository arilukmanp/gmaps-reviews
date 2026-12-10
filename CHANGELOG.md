# Changelog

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
