# gmaps-reviews

You run a web agency. A client wants their Google rating and a few reviews on the new site, as social proof. The official Places API wants a billing account and hands back five reviews with no photos. So you end up scraping Maps on every page view, which is slow and burns through browser time.

gmaps-reviews takes that job off your hands. It reads a place every couple of weeks, keeps the rating, the review count, and up to 100 reviews with photos and video links, then serves them as plain JSON. The client site fetches the JSON. That is the whole product.

It runs on Cloudflare Workers. There is no Google API key anywhere, so there is no Google bill. On the free plan you get 10 browser minutes a day, which is roughly 20 places per refresh. If you outgrow that, the $5 Workers plan includes 10 browser hours a month.

Live instance: https://gmaps-reviews.eiarlabs.workers.dev

## What the cron actually does

Twice a month, on the 1st and 15th at 10:00 WIB, it opens every registered place on Google Maps, reads the rating, the review count, and up to 100 reviews, saves them to the database, and closes the browser. The whole run is sequential, so one place at a time.

Client sites never touch Google. They read from the database, which is why a page load is fast and does not depend on Google being reachable. If a refresh fails, the old data stays put and the failure is recorded. A failed scrape never leaves a client site with an empty rating.

## What comes back

```json
{
  "place": {
    "place_id": null,
    "cid": "8940768362772546719",
    "name": "Example place",
    "rating": 4.3,
    "total_reviews": 373,
    "status": "ready",
    "fetched_at": "2026-12-10T18:10:02.891Z"
  },
  "reviews": [
    {
      "author": "A reviewer",
      "avatar": "https://lh3.googleusercontent.com/a/...",
      "rating": 5,
      "url": "https://www.google.com/maps/reviews/data=...",
      "text": "Great place, worth the trip.",
      "date": "2026-09-20",
      "relative_date": "2 months ago",
      "photos": ["https://lh3.googleusercontent.com/grass-cs/..."],
      "videos": [{ "thumbnail": "https://...", "url": "https://..." }],
      "owner_response": null
    }
  ]
}
```

## Stack

TypeScript, Hono, Zod for request validation, Drizzle over Cloudflare D1, Alchemy v2 for infrastructure and migrations, Cloudflare Browser Run through `@cloudflare/playwright`, and Vitest with the Workers pool for tests.

## Install and run locally

You need Node 24, pnpm, and a Cloudflare login that Alchemy can use (it reuses your wrangler session).

```sh
pnpm install
ADMIN_KEY=dev-admin-key pnpm dev
```

The Worker starts on http://localhost:1337. A local Chrome is used for scraping, so local runs do not eat your Cloudflare browser minutes.

## Deploy

```sh
ADMIN_KEY=some-long-random-string pnpm deploy
```

Alchemy creates the D1 database, applies migrations, uploads the Worker, and sets the cron triggers. It prints the deployed URL. Keep `ADMIN_KEY` somewhere safe; it is the only way to add or remove places. Locally it is read from `.dev.vars`, which is gitignored.

## Add a place

```sh
ADMIN_KEY=... SERVICE_URL=https://gmaps-reviews.<you>.workers.dev \
  pnpm place:add 8940768362772546719 "Example place"
```

You can pass a `place_id` (`ChIJ...`) or a decimal `cid`. The value you register is the key you read with later. Adding a place triggers a scrape immediately, so you do not wait for the next cron run.

## How many reviews you get

One refresh fetches up to 120 raw reviews from Google, keeps the ones that have text, sorts them by rating and then by date, and stores at most 100 per place. The public endpoint returns 20 by default. Anything the place does not have simply comes back empty.

## Ask for a specific amount

```sh
curl "https://gmaps-reviews.<you>.workers.dev/v1/places/8940768362772546719?limit=50"
```

`limit` defaults to 20 and is capped at 100, because that is all the database keeps per place. Order is rating descending, then date descending.

## Change the cron schedule

Edit the `crons` array in `alchemy.run.ts` and redeploy. Cron expressions are in UTC, so `0 3 1,15 * *` runs at 10:00 WIB on the 1st and 15th. Cloudflare does not support a literal "every 14 days", which is why the schedule is two fixed dates per month.

## Connect it to a client site

From the browser:

```js
const res = await fetch(
  "https://gmaps-reviews.<you>.workers.dev/v1/places/8940768362772546719?limit=5",
);
const { place, reviews } = await res.json();
```

CORS is open on the public route, so this works from any origin. Responses are cached for 6 hours at the edge, so traffic spikes cost nothing.

From a server (Astro, Next, a Cloudflare Function) the same fetch works. If you build the site statically, fetch at build time and redeploy when you want fresher numbers.

## API reference

| Method | Path | Auth | What it does |
|---|---|---|---|
| GET | `/` | none | health check |
| GET | `/v1/places/:id` | none | place data plus reviews; `?limit=` 1 to 100, default 20 |
| GET | `/admin/places` | `X-Admin-Key` | list registered places |
| POST | `/admin/places` | `X-Admin-Key` | register a place and scrape it now |
| POST | `/admin/places/:id/refresh` | `X-Admin-Key` | scrape one place again |
| DELETE | `/admin/places/:id` | `X-Admin-Key` | remove a place and its reviews |

Error responses are small: `{"error":"not_found"}` for an unknown id, `{"error":"unauthorized"}` without the admin key.

## Limits worth knowing

The free Browser Run allowance is the real constraint: about 20 to 30 seconds of browser time per place, 10 minutes per day on the free plan. Each public response is cached for 6 hours, and removing a place can leave a stale cached copy until that TTL expires. Reviews come from the public Maps frontend, so if Google changes its payload, the scraper needs a patch. The tests and the `runs` table are there to make that visible quickly.

## Docs

- [docs/specs/SPEC.md](docs/specs/SPEC.md) for the full contract, schema, and failure rules
- [docs/plans/PLAN.md](docs/plans/PLAN.md) for how it was built
- [AGENTS.md](AGENTS.md) for the invariants this repo holds to
