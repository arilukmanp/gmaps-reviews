#!/usr/bin/env node
// Add a place against a running service.
// Usage:
//   ADMIN_KEY=... SERVICE_URL=http://localhost:1337 pnpm place:add 8940768362772546719 "Example place"
//   ADMIN_KEY=... SERVICE_URL=https://<your-worker>.workers.dev pnpm place:add 8940768362772546719 "Example place"

const serviceUrl = (process.env.SERVICE_URL ?? "http://localhost:1337").replace(/\/$/, "");
const adminKey = process.env.ADMIN_KEY;
const cid = process.argv[2];
const label = process.argv[3];

if (!adminKey || !cid || !/^\d+$/.test(cid)) {
  console.error("usage: ADMIN_KEY=... [SERVICE_URL=...] pnpm place:add <decimal-cid> [label]");
  process.exit(1);
}

const body = { cid };
if (label) body.label = label;

const res = await fetch(`${serviceUrl}/admin/places`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-admin-key": adminKey },
  body: JSON.stringify(body),
});

const text = await res.text();
console.log(`HTTP ${res.status}`);
try {
  console.log(JSON.stringify(JSON.parse(text), null, 2));
} catch {
  console.log(text);
}
process.exit(res.ok ? 0 : 1);
