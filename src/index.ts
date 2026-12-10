import { Hono } from "hono";

const app = new Hono();

app.get("/", (c) => c.json({ service: "gmaps-reviews", ok: true }));

export default app;
