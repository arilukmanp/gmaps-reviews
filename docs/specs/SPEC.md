# GMaps Place Service — Specification

Status: draft for build. Last updated 2026-12-10.

## 1. Purpose

Serve Google Maps place data (name, rating, total reviews, selected reviews with photos and video URLs) to several of Ari's projects through one Worker, so the Google key is never needed and scraping runs in one place on one schedule.

## 2. Scope

In scope:

- Register a place once (place_id or decimal cid), scrape it immediately.
- Refresh every registered place twice a month via cron.
- Public read API by registered identifier.
- D1 persistence, HTTP caching, admin-only writes.

Non-goals:

- No Places API usage, no Google key.
- No public listing/search endpoint. You must know an identifier.
- No user accounts, no per-project API keys yet (all served data is public).
- No all-reviews pagination. Each place stores a ranked sample (max 100 text reviews).
- No historical charts: one row per review, replaced on each successful refresh (an audit table `runs` is kept).

## 3. Identifiers

| Term | Example | Notes |
|---|---|---|
| `place_id` | `ChIJj61dQgK6j4AR4GeTYWZsKWw` | Canonical Google id, used in `maps/place/?q=place_id:...` |
| `cid` | `8940768362772546719` | Decimal feature id, used in `maps?cid=...`; maps to `0x…:0x…` |
| `key` | `place_id` or `cid` | The identifier the admin registered; it is also the lookup key |

Registration accepts either. The value you register becomes the lookup key; a scrape updates the stored data but never overwrites that key. The service does not derive a `place_id` from a `cid` (or vice versa), so `place_id` stays empty for places registered by cid and the public route resolves by whatever was registered.

## 4. Architecture

```
cron (1st & 15th)            admin (POST /admin/places, POST /admin/places/:id/refresh)
      │                                   │
      └──────────► refreshPlace(env, place) ◄──────────┘
                        │
          Browser Run (Playwright)
                        │
      ┌─────────────────┴──────────────────┐
      │ 1. place page: name, rating, total │
      │ 2. datastore endpoint: reviews     │
      └─────────────────┬──────────────────┘
                        │ success only
                        ▼
                    D1 (places, reviews, runs)
                        │
          GET /v1/places/:id  ──► Cache API (6h) ──► JSON
```

One Worker owns everything. No VPS, no second service.

## 5. Data model (D1 / Drizzle, SQLite)

### places

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | `crypto.randomUUID()` |
| `place_id` | TEXT UNIQUE NULL | `ChIJ…` |
| `cid` | TEXT UNIQUE NULL | decimal string |
| `label` | TEXT NULL | human label for the admin list |
| `name` | TEXT NULL | scraped place name |
| `rating` | REAL NULL | 1.0–5.0 |
| `total_reviews` | INTEGER NULL | from the page |
| `status` | TEXT NOT NULL DEFAULT `pending` | `pending` \| `ready` \| `error` |
| `last_fetched_at` | TEXT NULL | ISO 8601 UTC |
| `last_error` | TEXT NULL | last failure message (truncated 500) |
| `created_at` | TEXT NOT NULL | ISO 8601 |
| `updated_at` | TEXT NOT NULL | ISO 8601 |

At least one of `place_id` / `cid` non-null (CHECK constraint).

### reviews

Replaced per place on each successful refresh.

| Column | Type | Notes |
|---|---|---|
| `place_id` | TEXT NOT NULL FK → places.id ON DELETE CASCADE | internal uuid |
| `review_id` | TEXT NOT NULL | Google review id; PK (`place_id`,`review_id`) |
| `author` | TEXT | |
| `avatar_url` | TEXT NULL | |
| `rating` | INTEGER | 1–5 |
| `url` | TEXT NULL | review permalink (`maps/reviews/data=…!1s<reviewId>…`) |
| `text` | TEXT NOT NULL | `<br>` → `\n` |
| `posted_at` | TEXT NULL | `YYYY-MM-DD` from epoch ms |
| `relative_date` | TEXT NULL | e.g. "a month ago" |
| `photos` | TEXT NOT NULL DEFAULT `'[]'` | JSON array of URLs |
| `videos` | TEXT NOT NULL DEFAULT `'[]'` | JSON array of `{thumbnail,url}` |
| `owner_response` | TEXT NULL | |
| `fetched_at` | TEXT NOT NULL | ISO 8601 |

Only reviews with non-empty text are stored.

### runs (audit)

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | uuid |
| `place_id` | TEXT NOT NULL FK → places.id ON DELETE CASCADE | |
| `trigger` | TEXT NOT NULL | `cron` \| `admin` \| `refresh` |
| `status` | TEXT NOT NULL | `success` \| `error` |
| `reviews_saved` | INTEGER | |
| `error` | TEXT NULL | |
| `started_at` | TEXT NOT NULL | |
| `finished_at` | TEXT NULL | |

## 6. Scrape contract

Port of `~/Agent-Workspace/projects/gmaps-place-spike/src/index.js`.

Input: one place, identified by `cid` or `place_id`.

Steps:

1. Open `https://www.google.com/maps/place/?q=place_id:<id>&hl=en` (place_id) or `https://www.google.com/maps?cid=<cid>&hl=en`.
2. If a search list appears, click the first result.
3. Read place header from the tab panel: name, rating, total reviews (scoped parse; related-place cards must not hijack it).
4. Extract `cid` from the final URL (`!1s0x…:0x…`).
5. Page the reviews datastore from inside the page:
   `GET https://www.google.com/httpservice/web/PrivateLocalSearchUiDataService/GetLocalBoqProxy?msc=gwsrpc&hl=en&gl=us&reqpld=<urlencoded JSON>`
   - first page `[null,[null×9,[null,2,null×7,20,null,[cid]]]]`
   - next pages use the returned cursor
   - stop at 6 pages (120 reviews) or when enough text reviews are collected
6. Map each row: id `r[5]`, author `r[3][0]`, avatar `r[3][1]`, rating `r[1]`, permalink `r[12]`, text `r[27]`, date `r[2][2]` (epoch ms), photos = media items without a 6th slot, videos = media items with a 6th slot (`{thumbnail: m[0], url: m[5]}`).
7. Keep only reviews with text; sort rating desc, then date desc; take up to 100 (hard cap).
8. Upsert place; delete + insert reviews; write `runs` row.

Failure semantics:

- Any failure after the place row exists: keep old data, set `places.status='error'` + `last_error`, write an `error` run. Never clear `reviews`.
- Failure before first success (new registration): row stays `pending`, endpoint returns 502.
- Free-plan `429` (1 new browser per 20s): retry once after 35s, then fail the run.

Limits: ~20–30 s of browser time per place. Free plan = 10 browser-minutes/day; a twice-monthly cron with ~20 places per run fits inside one day. More places → Workers Paid ($5/mo, 10 browser-hours included).

## 7. Schedules and triggers

| Trigger | When | Behavior |
|---|---|---|
| Cron | `0 3 1,15 * *` (1st and 15th, 10:00 WIB) | Refresh every registered place sequentially, 25 s apart |
| Register | `POST /admin/places` | Insert row, then refresh inline (bounded 90 s); respond with the result |
| Manual refresh | `POST /admin/places/:id/refresh` | Same refresh, inline, same bound |

Cron continues after a per-place failure; it never aborts the whole run.

## 8. HTTP API

Base: Worker host. All responses JSON. `Cache-Control` set on public reads.

Public surface: only `GET /v1/places/:id` is unauthenticated. Every `/admin/*` route requires `X-Admin-Key`. Anything else returns 404. There is no public list, no discovery, no write route.

### Admin (requires `X-Admin-Key`)

`POST /admin/places`

```json
{ "place_id": "ChIJ…", "label": "Wisata Borobudur" }
```

or

```json
{ "cid": "8940768362772546719", "label": "Example place" }
```

- 201: `{ "place": { "id", "place_id", "cid", "name", "rating", "total_reviews", "status", "last_fetched_at" }, "reviews": <count> }`
- 200: already registered → returns existing row (no duplicate scrape)
- 400: neither identifier, or malformed
- 401: missing/wrong admin key
- 502: scrape failed; `{ "place": {..., "status":"error"}, "error": "..." }`

`GET /admin/places` → `{ "places": [ …same shape… ] }`

`POST /admin/places/:id/refresh` → same body as register; `:id` is the internal uuid, place_id, or cid.

`DELETE /admin/places/:id` → 204; cascades reviews and runs.

### Public

`GET /v1/places/:id` where `:id` is the registered `place_id` or `cid`. Optional `?limit=` sets how many reviews come back: default 20, minimum 1, maximum 100 (the number stored per place).

200:

```json
{
  "place": {
    "place_id": "ChIJ…",
    "cid": "8940768362772546719",
    "name": "Example place",
    "rating": 4.3,
    "total_reviews": 373,
    "status": "ready",
    "fetched_at": "2026-12-10T16:39:16.809Z"
  },
  "reviews": [
    {
      "author": "Reviewer",
      "avatar": "https://lh3.googleusercontent.com/a/…",
      "rating": 4,
      "url": "https://www.google.com/maps/reviews/data=!4m8…!1sChZDSUhNMG9nS0VJQ0FnSUR2aUplbUhnEAE…",
      "text": "Untuk yg hobby mancing…",
      "date": "2024-12-17",
      "relative_date": "a year ago",
      "photos": ["https://lh3.googleusercontent.com/grass-cs/…"],
      "videos": [{ "thumbnail": "https://lh3.googleusercontent.com/grass-cs/…", "url": "https://lh3.googleusercontent.com/gpms-cs-s/…=m18" }],
      "owner_response": null
    }
  ]
}
```

404: unknown identifier → `{ "error": "not_found" }` (never scrapes on miss).

Registered but `pending`/`error` (no successful scrape yet): 200 with `place.rating = null`, `reviews: []`, and the real `status`.

## 9. Caching

- `GET /v1/places/:id`: Cache API in front of D1, `Cache-Control: public, max-age=21600` (6 h). Per-datacenter cache; no purge after cron, TTL is the coherence mechanism.
- Admin responses: `Cache-Control: no-store`.

## 10. Security

- `ADMIN_KEY` in Worker secret; constant-time compare (`crypto.subtle.timingSafeEqual`); 401 before parsing.
- Public read needs no auth: the registry is the guard. Only registered ids resolve; unknown ids never reach Google.
- Global rate limit backstop at the edge (e.g. 120 req/min total) to stop loops. No per-IP logic (Workers share egress).
- Admin endpoints rate-limited to 10 req/min.
- Never log the key or full admin headers.

## 11. Configuration

| Name | Kind | Purpose |
|---|---|---|
| `ADMIN_KEY` | secret | admin bearer value |
| `DB` | D1 binding | places/reviews/runs |
| `BROWSER` | Browser binding | Browser Run |
| `REVIEW_LIMIT` | var (100) | reviews stored per place (hard cap) |
| `REVIEW_PAGES` | var (6) | datastore pages fetched per refresh |
| `CACHE_TTL` | var (21600) | public read TTL seconds |

No Google key.

## 12. Testing

- Unit: zod schemas, identifier resolution, review row mapping (fixtures saved from the spike), sort/filter rules.
- Route tests: `@cloudflare/vitest-pool-workers`; D1 via shipped migration SQL; scraper injected as a fake so tests never launch a browser.
- Integration (manual, not CI): one real scrape against a known cid, asserting shape and `status: ready`.
- Failure test: fake scraper throws → old reviews survive, `status: error`, run row recorded.

## 13. Acceptance criteria

- [ ] `POST /admin/places` with a cid returns 201 and a ready place with up to 100 text reviews within 90 s.
- [ ] Same place registered twice returns 200 and one row.
- [ ] `GET /v1/places/<place_id>` and `<cid>` return identical data.
- [ ] Unknown id → 404 `{"error":"not_found"}` and no browser launch (verified via logs).
- [ ] Missing/wrong admin key → 401.
- [ ] Cron handler refreshes all places, writes one `runs` row each, and leaves other places untouched when one fails.
- [ ] A failed refresh preserves previous reviews and rating.
- [ ] Public response served from Cache API on the second hit (header `cf-cache-status: HIT` locally via `wrangler dev`).
- [ ] `pnpm check` (tsc) and `pnpm test` pass; migrations applied on a fresh D1.

## 14. Open decisions

Locked: admin auth is `X-Admin-Key` only; public path is `/v1/places/:id`.

1. Start on Workers Free (≈20 places max in one month) or move to Paid ($5)?
2. Custom domain now (`places.<domain>`) or stay on `workers.dev`?
3. Do we also expose `distribution` (5★…1★ counts) now that the scrape already sees it? Currently not in the response.
