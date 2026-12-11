import * as Alchemy from "alchemy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";

export default Alchemy.Stack(
  "gmaps-reviews",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    // Flat SQL folder, applied by Alchemy's D1 resource on reconcile.
    const db = yield* Cloudflare.D1.Database("gmaps-reviews-db", {
      name: "gmaps-reviews-db-production",
      migrations: "./database/migrations",
    });

    const worker = yield* Cloudflare.Worker("gmaps-reviews", {
      name: "gmaps-reviews",
      main: "./src/index.ts",
      crons: ["0 19 1,15 * *"],
      env: {
        DB: db,
        BROWSER: Cloudflare.Browser(),
        ADMIN_KEY: Config.Redacted("ADMIN_KEY"),
        REVIEW_LIMIT: "100",
        REVIEW_PAGES: "6",
        CACHE_TTL: "604800",
        BROWSER_CACHE_TTL: "43200",
      },
    });

    return {
      url: worker.url,
    };
  }),
);
