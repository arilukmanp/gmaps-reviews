export interface Env {
  DB: D1Database;
  BROWSER: BrowserRun;
  ADMIN_KEY: string;
  REVIEW_LIMIT?: string;
  REVIEW_PAGES?: string;
  CACHE_TTL?: string;
}
