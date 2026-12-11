export interface Env {
  DB: D1Database;
  BROWSER: BrowserRun;
  ADMIN_KEY: string;
  REVIEW_LIMIT?: string;
  REVIEW_PAGES?: string;
  /** Edge TTL in seconds, emitted as s-maxage. */
  CACHE_TTL?: string;
  /** Browser TTL in seconds, emitted as max-age. */
  BROWSER_CACHE_TTL?: string;
}
