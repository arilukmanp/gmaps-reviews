# gmaps-reviews

Do you run a web agency? Do you need Google ratings and reviews as social proof on your client's website, but you would rather not pay for another API?

This project does that one thing. You register any number of Google Maps places, one for each client site if you like, and it reads them all on a schedule, keeps the rating, the review count and up to 100 reviews, then serves each as JSON. There is no Google API key, no Google bill, and no scraping on every page view.

It runs on Cloudflare Workers, with D1 for storage and Playwright for the scraping. The free Workers plan gives 10 browser minutes a day, enough for about 20 places per refresh. A $5 Workers plan raises that to 10 browser hours a month.

Behind the scenes, twice a month, on the 1st and 15th at 19:00 UTC, the service opens every registered place, reads the rating, the review count and the reviews, and saves them to the database. Visitor traffic never touches Google. If a refresh/scraping fails, the previous data stays and the failure is recorded.

<p>&nbsp;</p>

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

<p>&nbsp;</p>

## Install and run locally

You need Node 24+, pnpm, and a Cloudflare login that Alchemy can use (it reuses your wrangler session).

```sh
pnpm install
ADMIN_KEY=dev-admin-key pnpm dev
```

The Worker starts on http://localhost:1337. Local runs use a local Chrome, so they do not spend Cloudflare browser minutes.

<p>&nbsp;</p>

## Deploy

```sh
ADMIN_KEY=some-long-random-string pnpm deploy
```

Alchemy creates the D1 database, applies migrations, uploads the Worker, sets the cron triggers, and prints the deployed URL. Keep `ADMIN_KEY` somewhere safe. It is the only credential that can add, refresh, or delete places. For local runs it is read from `.dev.vars`, which is gitignored.

<p>&nbsp;</p>

## Add a place

A place is registered by its decimal Google Maps cid. You can find it in a Maps link that looks like `https://www.google.com/maps?cid=8940768362772546719`.

```sh
curl -X POST https://<your-worker>.workers.dev/admin/places \
  -H "X-Admin-Key: $ADMIN_KEY" \
  -H "content-type: application/json" \
  -d '{"cid":"8940768362772546719","label":"Example place"}'
```

Registration scrapes the place immediately, so you do not wait for the next scheduled run. Do not call refresh right after adding, because the add already did the work and a second scrape just spends browser time. Repeat the add call for every place you need. The service holds as many as you register and refreshes all of them at the same schedule.

<p>&nbsp;</p>

## List places

```sh
curl https://<your-worker>.workers.dev/admin/places \
  -H "X-Admin-Key: $ADMIN_KEY"
```

<p>&nbsp;</p>

## Refresh one place

```sh
curl -X POST https://<your-worker>.workers.dev/admin/places/8940768362772546719/refresh \
  -H "X-Admin-Key: $ADMIN_KEY"
```

Refresh is for pulling new data before the next scheduled run. Adding a place already scrapes it, so refreshing immediately after an add is redundant and spends browser time twice. A refresh costs the same browser run as an add, roughly 20 to 70 seconds per place.

<p>&nbsp;</p>

## Delete a place

```sh
curl -X DELETE https://<your-worker>.workers.dev/admin/places/8940768362772546719 \
  -H "X-Admin-Key: $ADMIN_KEY"
```

This removes the place, its reviews, and its run history.

<p>&nbsp;</p>

## Read the data

```sh
curl https://<your-worker>.workers.dev/v1/places/8940768362772546719
```

The public route needs no key. Responses are cached for 7 days at the edge and 12 hours in browsers. The cache key includes the place's `updated_at` version, so every successful add, refresh, or cron run points the next request at a fresh key. Old entries expire on their own, and the refresh takes effect at the edge without a purge call. Each request still does one small D1 read to get the current version.

<p>&nbsp;</p>

## Ask for a specific amount of reviews

```sh
curl "https://<your-worker>.workers.dev/v1/places/8940768362772546719?limit=50"
```

`limit` defaults to 20 and is capped at 100, which is everything the database keeps per place. Reviews come back sorted by rating, then by date.

<p>&nbsp;</p>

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

<p>&nbsp;</p>

## How many reviews you get

One refresh fetches up to 120 raw reviews, throws away the ones without text, sorts the rest by rating and date, and stores at most 100 per place. A place with fewer reviews simply returns fewer.

<p>&nbsp;</p>

## Change the schedule

The default runs once every two weeks: `0 19 1,15 * *`, which fires at 19:00 UTC on the 1st and 15th. If you want once a month instead, change the `crons` array in `alchemy.run.ts` to `0 19 1 * *` and redeploy. Any cron expression Cloudflare supports works there, and one Worker can hold several. Expressions are in UTC, and Cloudflare does not support a literal "every 14 days", which is why the default uses two fixed dates per month.

<p>&nbsp;</p>

## Connect it to a client site

Your client's website needs its rating and a few reviews on the page, and you do not want to build a scraper or manage a Google key for every project. Register the place once, then let the site fetch the JSON with a plain `fetch`. From the browser:

```js
const res = await fetch(
  "https://<your-worker>.workers.dev/v1/places/8940768362772546719?limit=5",
);
const { place, reviews } = await res.json();
```

CORS is open on the public route, so this works from any origin. From a server (Astro, Next, a Cloudflare Function) the same fetch works. For a static build, fetch at build time and rebuild when you want fresher numbers.

<p>&nbsp;</p>

## API reference

| Method | Path | Auth | What it does |
|---|---|---|---|
| GET | `/` | none | health check |
| GET | `/v1/places/:cid` | none | place data plus reviews; `?limit=` 1 to 100, default 20 |
| GET | `/admin/places` | `X-Admin-Key` | list registered places |
| POST | `/admin/places` | `X-Admin-Key` | register a cid and scrape it immediately |
| POST | `/admin/places/:cid/refresh` | `X-Admin-Key` | scrape one place early; costs a browser run |
| DELETE | `/admin/places/:cid` | `X-Admin-Key` | remove a place, its reviews, and its runs |

Errors are small: `{"error":"not_found"}` for an unknown cid, `{"error":"unauthorized"}` without the admin key.

<p>&nbsp;</p>

## Limits and gotchas

The free browser allowance is the real constraint: about 20 to 30 seconds per place, 10 minutes per day on the free plan. Every add, refresh, and cron run spends that allowance. Add scrapes once, so a refresh right after an add pays twice for the same data. Public responses cache for 7 days at the edge and 12 hours in browsers, so a visitor can hold an old copy for half a day after a refresh; the version key makes fresh data available at the edge on the next request. Reviews come from the public Maps frontend rather than an official API, so a Google payload change means patching the scraper. The `runs` table and the test suite exist to make that visible quickly.

<p>&nbsp;</p>

## Disclaimer

This project reads data from the public Google Maps web frontend. It does not use the official Places API and is not affiliated with or endorsed by Google. Use it at your own risk. The maintainers accept no responsibility for any misuse, abuse, account restrictions, or other consequences that come from running it. If you need guaranteed terms and support, use the official API.

<p>&nbsp;</p>

## License

MIT. See [LICENSE](LICENSE).
