import { Hono } from "hono";
import type { Env } from "./env";
import { adminRoutes } from "./routes/admin";
import { publicRoutes } from "./routes/public";
import type { ScrapeFn } from "./services/refresh";

export interface AppDeps {
  scrape?: ScrapeFn;
}

export function createApp(deps: AppDeps = {}) {
  const app = new Hono<{ Bindings: Env }>();

  app.get("/", (c) => c.json({ service: "gmaps-reviews", ok: true }));
  app.route("/admin", adminRoutes({ scrape: deps.scrape }));
  app.route("/v1", publicRoutes());

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  app.onError((err, c) => {
    console.error("unhandled", err);
    return c.json({ error: "internal_error" }, 500);
  });

  return app;
}
