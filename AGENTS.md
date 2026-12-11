# AGENTS.md

## Invariants

- Read routes (`/v1/...`) never touch Google and never launch a browser. They only read D1 (plus the Cache API).
- The public cache key must include `place.updated_at` (the version) and the effective `limit`. Never cache on the raw URL alone, or a refresh keeps serving stale data until the TTL. Every successful or failed refresh writes a new `updated_at`, which revalidates the place everywhere.
- Edge and browser TTLs are separate: `CACHE_TTL` is emitted as `s-maxage` (default 604800) and `BROWSER_CACHE_TTL` as `max-age` (default 43200). Browsers ignore `s-maxage`.
- Only two code paths may scrape: the cron (1st and 15th), and the admin register/refresh endpoints. Both call the same `refreshPlace()` function in `src/services/refresh.ts`. Register always scrapes once; a duplicate cid does not. Refresh is an explicit re-scrape, costs another browser run, and must never be called right after an add.
- A failed scrape must never erase the last good data. Upsert the place row only on success; record the error in `runs` and `places.last_error`.
- Only registered places are scraped or served. An unknown id returns 404 without a Google call.
- No Google API key exists in this project. The only secret is `ADMIN_KEY`.
- Never log the admin key. Compare it in constant time.

## Adding a place

Documented in `README.md` as plain curl calls. The canonical write path is `POST /admin/places` with `X-Admin-Key`; `scripts/place-add.mjs` is a thin wrapper around the same request.

## Docs

- `docs/specs/SPEC.md` is the contract. Change it before changing behavior.
- `docs/plans/PLAN.md` is the build order.

## Stack rules

- pnpm only; update deps with `pnpm add`/`pnpm up`, never by hand-editing versions.
- Drizzle migrations are generated and committed; deploy consumes `database/migrations/*.sql` only (no `meta/` in the deploy folder).
- The D1 database has an explicit name, `<project>-db-production` (here `gmaps-reviews-db-production`). Never rely on Alchemy's generated `<app>-<stage>-<id>-<hash>` name.
- Deploy wiring lives in `infra/stack.ts` (Worker, D1, cron, bindings). Root `alchemy.run.ts` is only a re-export so Alchemy finds the stack.
- Database files live under `database/`: `schema.ts`, `drizzle.config.ts`, `drizzle/` (drizzle-kit output and meta), and `migrations/` (flat SQL that Alchemy applies).
- Schema changes ship with a migration and a test that runs the shipped SQL.
