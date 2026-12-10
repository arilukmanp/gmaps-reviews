#!/usr/bin/env node
// Add or refresh a place against a running service.
// Usage:
//   ADMIN_KEY=... SERVICE_URL=http://localhost:1337 pnpm place:add <place_id|cid> [label]
//   ADMIN_KEY=... SERVICE_URL=https://gmaps-reviews.<sub>.workers.dev pnpm place:add 2006223698496960123 "Embung Krapyak"

const serviceUrl = (process.env.SERVICE_URL ?? "http://localhost:1337").replace(/\/$/, "");
const adminKey = process.env.ADMIN_KEY;
const id = process.argv[2];
const label = process.argv[3];

if (!adminKey || !id) {
  console.error("usage: ADMIN_KEY=... [SERVICE_URL=...] pnpm place:add <place_id|cid> [label]");
  process.exit(1);
}

const body = /^\d+$/.test(id) ? { cid: id } : { place_id: id };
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
