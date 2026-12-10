# gmaps-reviews

Do you run a web agency? Do you need Google ratings and reviews as social proof on your client's website, but you would rather not pay for another API?

This project does that one thing. It reads a Google Maps place on a schedule, keeps the rating, the review count and up to 100 reviews, then serves them as JSON. The client site fetches the JSON. There is no Google API key, no Google bill, and no scraping on every page view.

It runs on Cloudflare Workers, with D1 for storage and Browser Run for the scraping. The free Workers plan gives 10 browser minutes a day, enough for about 20 places per refresh. A $5 Workers plan raises that to 10 browser hours a month.

What the cron does, in plain words: twice a month, at 19:00 UTC on the 1st and 15th, it opens every registered place, reads the rating, the review count and the reviews, saves them, and closes the browser. Visitor traffic never touches Google. If a refresh fails, the previous data stays and the failure is recorded.

## Stack

| Piece | Role |
|---|---|
| TypeScript | language |
| Hono | HTTP routing |
| Zod | request validation |
| Drizzle ORM | schema and queries |
| Cloudflare D1 | storage (SQLite) |
| Alchemy v2 | deploy, bindings, migrations |
| Cloudflare Browser Run + `@cloudflare/playwright` | scraping |
| Vitest with the Workers pool | tests |
| pnpm | package manager |

## Install and run locally

You need Node 24, pnpm, and a Cloudflare login that Alchemy can use (it reuses your wrangler session).

```sh
pnpm install
ADMIN_KEY=dev-admin-key pnpm dev
```

The Worker starts on http://localhost:1337. Local runs use a local Chrome, so they do not spend Cloudflare browser minutes.

## Deploy

```sh
ADMIN_KEY=some-long-random-string pnpm deploy
```

Alchemy creates the D1 database, applies migrations, uploads the Worker, sets the cron triggers, and prints the deployed URL. Keep `ADMIN_KEY` somewhere safe. It is the only credential that can add, refresh, or delete places. For local runs it is read from `.dev.vars`, which is gitignored.

## Add a place

A place is registered by its decimal Google Maps cid. You can find it in a Maps link that looks like `https://www.google.com/maps?cid=8940768362772546719`.

```sh
curl -X POST https://<your-worker>.workers.dev/admin/places \
  -H "X-Admin-Key: $ADMIN_KEY" \
  -H "content-type: application/json" \
  -d '{"cid":"8940768362772546719","label":"Example place"}'
```

Registration scrapes the place immediately, so you do not wait for the next cron run.

## List places

```sh
curl https://<your-worker>.workers.dev/admin/places \
  -H "X-Admin-Key: $ADMIN_KEY"
```

## Refresh one place

```sh
curl -X POST https://<your-worker>.workers.dev/admin/places/8940768362772546719/refresh \
  -H "X-Admin-Key: $ADMIN_KEY"
```

## Delete a place

```sh
curl -X DELETE https://<your-worker>.workers.dev/admin/places/8940768362772546719 \
  -H "X-Admin-Key: $ADMIN_KEY"
```

This removes the place, its reviews, and its run history.

## Read the data

```sh
curl https://<your-worker>.workers.dev/v1/places/8940768362772546719
```

The public route needs no key. Responses are cached at the edge for 6 hours.

## Ask for a specific amount of reviews

```sh
curl "https://<your-worker>.workers.dev/v1/places/8940768362772546719?limit=50"
```

`limit` defaults to 20 and is capped at 100, which is everything the database keeps per place. Reviews come back sorted by rating, then by date.

## What comes back

```json
{
  "place": {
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

## How many reviews you get

One refresh fetches up to 120 raw reviews, throws away the ones without text, sorts the rest by rating and date, and stores at most 100 per place. A place with fewer reviews simply returns fewer.

## Change the schedule

Edit the `crons` array in `alchemy.run.ts` and redeploy. Cron expressions are in UTC, so `0 19 1,15 * *` fires at 19:00 UTC on the 1st and 15th. Cloudflare does not support a literal "every 14 days", which is why the schedule uses two fixed dates per month.

## Connect it to a client site

From the browser:

```js
const res = await fetch(
  "https://<your-worker>.workers.dev/v1/places/8940768362772546719?limit=5",
);
const { place, reviews } = await res.json();
```

CORS is open on the public route, so this works from any origin. From a server (Astro, Next, a Cloudflare Function) the same fetch works. For a static build, fetch at build time and rebuild when you want fresher numbers.

## API reference

| Method | Path | Auth | What it does |
|---|---|---|---|
| GET | `/` | none | health check |
| GET | `/v1/places/:cid` | none | place data plus reviews; `?limit=` 1 to 100, default 20 |
| GET | `/admin/places` | `X-Admin-Key` | list registered places |
| POST | `/admin/places` | `X-Admin-Key` | register a cid and scrape it now |
| POST | `/admin/places/:cid/refresh` | `X-Admin-Key` | scrape one place again |
| DELETE | `/admin/places/:cid` | `X-Admin-Key` | remove a place, its reviews, and its runs |

Errors are small: `{"error":"not_found"}` for an unknown cid, `{"error":"unauthorized"}` without the admin key.

## Limits and gotchas

The free browser allowance is the real constraint: about 20 to 30 seconds per place, 10 minutes per day on the free plan. Public responses cache for 6 hours, so a deleted place can linger in an edge cache until that expires. Reviews come from the public Maps frontend rather than an official API, so a Google payload change means patching the scraper. The `runs` table and the test suite exist to make that visible quickly.

## License

MIT. See [LICENSE](LICENSE).
