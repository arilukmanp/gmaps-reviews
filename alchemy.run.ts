/**
 * Alchemy entrypoint. The stack itself lives in ./infra/stack.ts; this file
 * stays at the repo root so `alchemy dev` / `alchemy deploy` resolve the
 * project without extra flags.
 */
export { default } from "./infra/stack";
