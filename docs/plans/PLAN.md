# GMaps Place Service Implementation Plan

> **For Hermes:** implement task-by-task; keep `docs/specs/SPEC.md` authoritative. Each task ends with the listed verification and a commit.

**Goal:** Ship a single Cloudflare Worker that stores Google Maps place data in D1, refreshes it twice a month, seeds a place immediately on registration, and serves it by registered `place_id`/`cid`.

**Architecture:** Hono app on Workers. Browser Run (Playwright) scrape ported from `~/Agent-Workspace/projects/gmaps-place-spike/src/index.js`. D1 via Drizzle. Alchemy v2 manages Worker + D1 + migrations. Cron `0 3 1,15 * *` and admin endpoints call one `refreshPlace()` function. Public reads hit the Cache API in front of D1.

**Tech stack:** TypeScript, Hono, Zod, Drizzle ORM + drizzle-kit, D1, Alchemy (v2), `@cloudflare/playwright`, Vitest + `@cloudflare/vitest-pool-workers`, pnpm, Wrangler.

**Status 2026-12-10:** all phases delivered. Deployed at `https://gmaps-reviews.eiarlabs.workers.dev`; 17 tests green. The repo now carries the review `?limit` param, 100 stored reviews per place, and the twice-monthly cron; production still runs the previous build until the next deploy.

---

## Phase 0 — Bootstrap and risk checks

### Task 0.1: Scaffold the package

**Files:** `package.json`, `tsconfig.json`, `.gitignore`, `src/index.ts` (placeholder)

Steps:

1. `pnpm init`, set `"type": "module"`.
2. Add deps: `pnpm add hono zod drizzle-orm @cloudflare/playwright`.
3. Add dev deps: `pnpm add -D wrangler typescript @cloudflare/workers-types drizzle-kit alchemy vitest @cloudflare/vitest-pool-workers`.
4. Scripts: `dev` (`alchemy dev`), `deploy` (`alchemy deploy`), `check` (`tsc --noEmit`), `test` (`vitest run`), `db:generate` (`drizzle-kit generate`), `place:add` (node script, added in Task 6.1).
5. `tsconfig.json`: `strict`, `moduleResolution: bundler`, `types: ["@cloudflare/workers-types"]`.

Verify: `pnpm check` passes on the placeholder; `pnpm ls alchemy` prints the installed line (v1 vs v2).

### Task 0.2: Alchemy stack skeleton (Worker + D1)

**Files:** `alchemy.run.ts`

- Declare the D1 database and the Worker (Hono entry) with the DB binding.
- Read the installed `alchemy` `.d.ts` first: v2 uses `main`, `env`, Effect generators; v1 uses `entrypoint`, `bindings`.

Verify: `alchemy dev` boots and `GET /` answers 200 from the placeholder.

**RISK — check before building on it:** confirm the installed Alchemy line can bind Browser Run (`browser = { binding: "BROWSER" }`) and declare `crons`. If either is unsupported, stop and pick the fallback: keep `wrangler.jsonc` as the binding/cron source of truth and run `wrangler deploy` for this project, leaving Alchemy to manage only what it supports. Record the decision in this plan before Phase 2.

### Task 0.3: Decide deploy path

Record: one canonical deploy command, stage name, worker name (`gmaps-reviews`), and whether `workers.dev` or a custom domain is used. One recipe only, documented in README.

---

## Phase 1 — Database

### Task 1.1: Drizzle schema

**Files:** `database/schema.ts`, `database/drizzle.config.ts`

- Tables per SPEC §5: `places`, `reviews` (composite PK `place_id`+`review_id`, FK cascade), `runs`.
- Explicit index names (`places_place_id_idx`, `reviews_place_id_idx`, `runs_place_id_idx`).
- CHECK: at least one of `place_id`/`cid` non-null.

Verify: `pnpm db:generate` emits `database/migrations/0000_*.sql` containing 3 CREATE TABLEs.

### Task 1.2: Migration applies + DB client

**Files:** `src/db/client.ts`, `test/migrations.test.ts`

- Lazy client: `drizzle(env.DB)` built per request (never at module import — alchemy/workerd import-time env is absent).
- Test runs the shipped `.sql` on a fresh test D1 and asserts `sqlite_master` has all 3 tables.

Verify: `pnpm test` passes the migration test; `alchemy dev` boots with an empty but migrated DB.

---

## Phase 2 — Scraper port

### Task 2.1: Port the scraper

**Files:** `src/scrapers/places.ts` (port), reference `~/Agent-Workspace/projects/gmaps-place-spike/src/index.js`

- `scrapePlace(env, { placeId?, cid? }) → { place: { cid, placeId?, name, rating, totalReviews }, reviews: [...] }`
- Keep: place-header parse scoped to the tab panel; datastore request shape; media split (6th slot = video); text-only filter; rating desc + date desc sort; `limit`/`pages` from env.
- Throw typed errors (`ScrapeError`) with a short message; never return partial garbage.

Verify: `pnpm check`.

### Task 2.2: Row-mapping fixtures

**Files:** `test/fixtures/*.json` (saved rows: Reviewer with 1 video, rating-only rows), `test/mapping.test.ts`

Assert: video separated from photos; empty text dropped; sort order deterministic; avatar/date/photos/videos mapped.

Verify: `pnpm test` passes mapping tests.

### Task 2.3: Live scrape check (manual)

**Files:** `scripts/scrape-one.ts` or a dev-only `/__scrape?cid=` route guarded by `ADMIN_KEY`.

Verify once against cid `8940768362772546719`: name "Example place", rating 4.3, up to 100 text reviews, at least one review with photos and a video. Costs ~20 s of browser time.

---

## Phase 3 — Refresh service

### Task 3.1: `refreshPlace()`

**Files:** `src/services/refresh.ts`

- Scrape; on success update `places` (name, rating, total, status=ready, last_fetched_at), replace reviews via one `db.batch([delete, insert…])`, insert `runs(success)`.
- On failure: set `status=error`, `last_error`; keep reviews; insert `runs(error)`.
- Retry once on `429` after 35 s.

Verify: unit test with a fake scraper (success and throw).

### Task 3.2: Registration flow

**Files:** `src/services/register.ts`

- Validate identifier; insert row `pending`; if the key exists return existing row; call `refreshPlace()` with a 90 s bound; map outcome to 201/200/502.

Verify: tests for new, duplicate, invalid, scrape-failure.

---

## Phase 4 — HTTP API

### Task 4.1: Hono app

**Files:** `src/app.ts`, `src/index.ts`

- Error handler → `{ error }` with correct status; request id; `Cache-Control: no-store` on `/admin/*`.

### Task 4.2: Admin auth + routes

**Files:** `src/middleware/admin-auth.ts`, `src/routes/admin.ts`

- Constant-time key compare; 401 before parsing.
- `POST /admin/places`, `GET /admin/places`, `POST /admin/places/:id/refresh`, `DELETE /admin/places/:id`.

Verify: route tests — 401 without key, 201 new, 200 duplicate, 400 invalid body, 204 delete.

### Task 4.3: Public route + cache

**Files:** `src/routes/public.ts`

- Resolve by `place_id` or `cid`; 404 unknown; 200 registered (even pending, with status).
- Cache API wrapper with `CACHE_TTL`; JSON shape per SPEC §8.

Verify: tests for hit/miss/unknown; second request served from cache.

---

## Phase 5 — Cron

### Task 5.1: Scheduled handler

**Files:** `src/cron.ts`, entry export `scheduled`

- Select all places; loop sequentially; `await refreshPlace()`; sleep 25 s between launches; per-place try/catch; log summary.

Verify: test with 3 places + fake scraper (one throws) → 3 run rows, 2 success, 1 error, others still refreshed.

---

## Phase 6 — Scripts and docs

### Task 6.1: `pnpm place:add`

**Files:** `scripts/place-add.ts`

- POST to `${SERVICE_URL}/admin/places` with `X-Admin-Key` from env; print the JSON result.

Verify: against local dev and (later) production.

### Task 6.2: Docs refresh

- README: one deploy command, one add-place procedure, endpoint examples.
- AGENTS.md: invariants already written; update if behavior changes.

---

## Phase 7 — Deploy and verify

### Task 7.1: Deploy

- Set `ADMIN_KEY` secret; deploy stage; confirm D1 + migrations applied.
- Register `8940768362772546719` in production; expect 201 and a ready place.

### Task 7.2: Production smoke

```sh
curl -s https://<host>/v1/places/8940768362772546719 | jq '.place'
curl -s -o /dev/null -w '%{http_code}\n' https://<host>/v1/places/doesnotexist   # expect 404
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<host>/admin/places     # expect 401
```

Verify cron appears in the dashboard with `0 3 1,15 * *`.

---

## Files likely to change

```
package.json
tsconfig.json
alchemy.run.ts
database/schema.ts
database/drizzle.config.ts
database/migrations/0000_*.sql
src/index.ts
src/app.ts
src/env.ts
src/db/client.ts
src/scrapers/places.ts
src/services/refresh.ts
src/services/register.ts
src/middleware/admin-auth.ts
src/routes/admin.ts
src/routes/public.ts
src/cron.ts
scripts/place-add.ts
test/*.test.ts
README.md
AGENTS.md
docs/specs/SPEC.md
```

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Alchemy v2 cannot bind Browser Run or crons | Phase 0 check; fallback to `wrangler.jsonc` + `wrangler deploy` |
| Alchemy v2 peer-pin friction (drizzle-kit rc, effect rc) | Scoped `overrides` per the alchemy-d1-dev skill; verify `pnpm ls --all` after install |
| Google changes the datastore payload | Whole scrape is one module; fixtures + one live check catch drift; failure keeps old data |
| Browser minutes on Free (10/day) | Sequential cron with 25 s spacing; Paid plan if >20 places |
| D1 multi-statement atomicity | `db.batch()` for delete+insert; single-row upserts otherwise |
| 429 on back-to-back browser launches | Single retry after 35 s; cron never launches in parallel |
| Admin key leak | Constant-time compare, no logging, rotate via secret update |

## Verification summary

- `pnpm check` — TypeScript strict clean.
- `pnpm test` — mapping, refresh, routes, cron, migrations.
- One manual live scrape per release.
- Production smoke commands in Task 7.2.

## Open questions (from SPEC §14)

Public path naming, reviews-per-place override, Free vs Paid, custom domain, exposing star distribution.
