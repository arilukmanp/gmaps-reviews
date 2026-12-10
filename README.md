# gmaps-reviews

A small Cloudflare Workers service that keeps a registry of Google Maps places and serves their rating, review count, and reviews over HTTP. Scraping runs on Cloudflare Browser Run (Playwright), data lives in D1, and only registered places are ever scraped or served.

Public surface is read-only: exactly one endpoint, `GET /v1/places/:id`. Adding a place is admin-only (`X-Admin-Key`).

No Google Places API key is involved: the source is the public Maps frontend itself.

## Docs

- [docs/specs/SPEC.md](docs/specs/SPEC.md) — what the service does, API contract, data model, limits.
- [docs/plans/PLAN.md](docs/plans/PLAN.md) — implementation phases, tasks, verification.
- [AGENTS.md](AGENTS.md) — rules for agents working in this repo.

## Adding a place (after the service ships)

```sh
curl -X POST https://<service-host>/admin/places \
  -H "X-Admin-Key: $ADMIN_KEY" \
  -H "content-type: application/json" \
  -d '{"cid":"2006223698496960123","label":"Embung Krapyak"}'
```

Registration accepts a `place_id` (`ChIJ...`) or a decimal `cid`, and triggers an immediate scrape so the data is available without waiting for the monthly cron.

Public read:

```sh
curl https://<service-host>/v1/places/<place_id-or-cid>
```

## Stack

Hono · Zod · Drizzle · D1 · Alchemy · Cloudflare Browser Run (`@cloudflare/playwright`) · Vitest (Workers pool) · TypeScript · pnpm.
