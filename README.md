# gmaps-reviews

A small Cloudflare Workers service that keeps a registry of Google Maps places and serves their rating, review count, and reviews over HTTP. Scraping runs on Cloudflare Browser Run (Playwright), data lives in D1, and only registered places are ever scraped or served.

Public surface is read-only: exactly one endpoint, `GET /v1/places/:id`. Adding a place is admin-only (`X-Admin-Key`).

Live: https://gmaps-reviews.eiarlabs.workers.dev

## Admin key

The production key is generated at deploy time and stored in `.dev.vars` (gitignored) for local use. Set `ADMIN_KEY` in the deploy environment to rotate it; the Worker reads it as a secret binding.

No Google Places API key is involved: the source is the public Maps frontend itself.

## Docs

- [docs/specs/SPEC.md](docs/specs/SPEC.md) — what the service does, API contract, data model, limits.
- [docs/plans/PLAN.md](docs/plans/PLAN.md) — implementation phases, tasks, verification.
- [AGENTS.md](AGENTS.md) — rules for agents working in this repo.

## Adding a place

```sh
ADMIN_KEY=... SERVICE_URL=http://localhost:1337 pnpm place:add 2006223698496960123 "Embung Krapyak"
```

Registration accepts a `place_id` (`ChIJ...`) or a decimal `cid`, and triggers an immediate scrape so the data is available without waiting for the monthly cron.

Public read:

```sh
curl https://<service-host>/v1/places/<place_id-or-cid>
```

## Stack

Hono · Zod · Drizzle · D1 · Alchemy · Cloudflare Browser Run (`@cloudflare/playwright`) · Vitest (Workers pool) · TypeScript · pnpm.
