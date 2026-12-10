import type { MiddlewareHandler } from "hono";
import type { Env } from "../env";

// Constant-time comparison: length leak is bounded to "is the key length
// right", which is not secret enough to matter for a single admin key.
function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  const len = Math.max(ab.length, bb.length);
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export const requireAdmin: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const expected = c.env.ADMIN_KEY ?? "";
  const provided = c.req.header("x-admin-key") ?? "";
  if (!expected || !timingSafeEqual(expected, provided)) {
    return c.json({ error: "unauthorized" }, 401);
  }
  await next();
};
