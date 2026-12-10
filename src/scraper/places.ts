import { launch } from "@cloudflare/playwright";
import type { Env } from "../env";

// Scrapes one Google Maps place: header data from the place page, reviews from
// the Maps frontend datastore endpoint (20 per page, cursor paged), called from
// inside the page so it inherits the same session.
//
// Ported from ~/Agent-Workspace/projects/gmaps-place-spike.

const REVIEWS_ENDPOINT =
  "https://www.google.com/httpservice/web/PrivateLocalSearchUiDataService/GetLocalBoqProxy";
const SORT_NEWEST = 2;
const PAGE_SIZE = 20;

export interface ScrapedVideo {
  thumbnail: string | null;
  url: string;
}

export interface ScrapedReview {
  reviewId: string;
  author: string | null;
  avatar: string | null;
  rating: number | null;
  url: string | null;
  text: string;
  postedAt: string | null;
  relativeDate: string | null;
  photos: string[];
  videos: ScrapedVideo[];
  ownerResponse: string | null;
}

export interface ScrapeResult {
  place: {
    cid: string | null;
    placeId: string | null;
    name: string;
    rating: number | null;
    totalReviews: number | null;
  };
  reviews: ScrapedReview[];
}

export class ScrapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScrapeError";
  }
}

export interface ScrapeOptions {
  limit?: number;
  pages?: number;
}

function targetUrl(input: { placeId?: string | null; cid?: string | null }): string {
  if (input.placeId) {
    return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(input.placeId)}&hl=en`;
  }
  if (input.cid) {
    return `https://www.google.com/maps?cid=${input.cid}&hl=en`;
  }
  throw new ScrapeError("placeId or cid required");
}

export function selectReviews(reviews: ScrapedReview[], limit: number): ScrapedReview[] {
  const seen = new Set<string>();
  const textOnly = reviews.filter((r) => {
    if (!r.reviewId || seen.has(r.reviewId)) return false;
    if (!(r.text || "").trim()) return false;
    seen.add(r.reviewId);
    return true;
  });
  textOnly.sort((a, b) => {
    const byRating = (b.rating ?? 0) - (a.rating ?? 0);
    if (byRating !== 0) return byRating;
    return String(b.postedAt ?? "").localeCompare(String(a.postedAt ?? ""));
  });
  return textOnly.slice(0, limit);
}

export async function scrapePlace(
  env: Env,
  input: { placeId?: string | null; cid?: string | null },
  options: ScrapeOptions = {},
): Promise<ScrapeResult> {
  const limit = Math.min(Math.max(options.limit ?? Number(env.REVIEW_LIMIT ?? 20), 1), 100);
  const pages = Math.min(Math.max(options.pages ?? Number(env.REVIEW_PAGES ?? 6), 1), 10);

  const browser = await launch(env.BROWSER as never);
  try {
    const context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      locale: "en-US",
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    await page.goto(targetUrl(input), { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(5000);

    // Search pages need one click into the first result.
    const opened = await page.evaluate(() => {
      const doc = (globalThis as unknown as { document: any }).document;
      const hasPanel = [...doc.querySelectorAll('[role="tab"], button')].some((el: any) =>
        /^reviews/i.test((el.textContent || "").trim()),
      );
      if (hasPanel) return "already-on-place";
      const a = doc.querySelector('a[href*="/maps/place/"]');
      if (!a) return "no-result-link";
      a.click();
      return "clicked-first-result";
    });
    if (opened === "clicked-first-result") await page.waitForTimeout(5000);

    const meta = await page.evaluate(() => {
      const doc = (globalThis as unknown as { document: any }).document;
      const loc = (globalThis as unknown as { location: any }).location;
      const tab = [...doc.querySelectorAll('[role="tab"]')].find((t: any) =>
        /^reviews/i.test((t.textContent || "").trim()),
      );
      let panel: any = tab ?? null;
      for (let i = 0; i < 10 && panel; i++) {
        if (/[0-5][.,]\d\s*\n\s*[\d.,]+\s*reviews/i.test(panel.innerText || "")) break;
        panel = panel.parentElement;
      }
      const panelText: string = panel?.innerText ?? "";
      const bodyText: string = doc.body?.innerText ?? "";
      const aria: string[] = [...doc.querySelectorAll("[aria-label]")].map((el: any) =>
        el.getAttribute("aria-label"),
      );
      const panelMatch = /([0-5][.,]\d)\s*\n\s*([\d.,]+)\s*reviews/i.exec(panelText);
      const textMatch = /([0-5][.,]\d)\s*\n\s*([\d.,]+)\s*reviews/i.exec(bodyText);
      const ariaMatch = aria
        .map((l) => /^([0-9.]+) stars ([0-9,]+) Reviews$/.exec(l || ""))
        .find(Boolean);
      const dist = [
        ...new Map(
          aria
            .map((l) => /^([1-5]) stars?, ([0-9,]+) reviews$/.exec(l || ""))
            .filter(Boolean)
            .map((m) => [Number(m![1]), Number(m![2].replace(/,/g, ""))]),
        ).entries(),
      ].map(([stars, count]) => ({ stars, count }));
      const totalFromDist = dist.reduce((s, d) => s + d.count, 0);
      const num = (s: string) => Number(String(s).replace(/[.,]/g, ""));
      const match = panelMatch ?? textMatch;
      const rating = match
        ? Number(match[1].replace(",", "."))
        : ariaMatch
          ? Number(ariaMatch[1])
          : totalFromDist
            ? Math.round((dist.reduce((s, d) => s + d.stars * d.count, 0) / totalFromDist) * 10) /
              10
            : null;

      return {
        title: doc.title as string,
        href: loc.href as string,
        rating,
        totalReviews: match
          ? num(match[2])
          : ariaMatch
            ? num(ariaMatch[2])
            : totalFromDist || null,
      };
    });

    const cid = /!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i.exec(meta.href)?.[1] ?? input.cid ?? null;

    const fetched = cid
      ? await page.evaluate(
          async ({
            cid,
            pages,
            limit,
            endpoint,
            sort,
            pageSize,
          }: {
            cid: string;
            pages: number;
            limit: number;
            endpoint: string;
            sort: number;
            pageSize: number;
          }) => {
            const out: any[] = [];
            let cursor: string | null = null;
            for (let i = 0; i < pages; i++) {
              const inner: any[] = cursor
                ? [null, sort, ...Array(9).fill(null), [cid], ...Array(7).fill(null), cursor]
                : [null, sort, ...Array(7).fill(null), pageSize, null, [cid]];
              const reqpld = encodeURIComponent(
                JSON.stringify([null, [...Array(9).fill(null), inner]]),
              );
              const res = await fetch(`${endpoint}?msc=gwsrpc&hl=en&gl=us&reqpld=${reqpld}`, {
                headers: { accept: "*/*" },
              });
              const raw = await res.text();
              let doc: any = null;
              try {
                doc = JSON.parse(raw.slice(raw.indexOf("\n") + 1));
              } catch {
                break;
              }
              const rows: any[] = doc?.[1]?.[10]?.[2] ?? [];
              cursor = doc?.[1]?.[10]?.[6] ?? null;
              for (const r of rows) {
                if (!r?.[5]) continue;
                const media: any[] = Array.isArray(r[14]) ? r[14] : [];
                const postedAt = Number(r[2]?.[2]);
                out.push({
                  reviewId: r[5],
                  author: r[3]?.[0] ?? null,
                  avatar: r[3]?.[1] ?? null,
                  rating: r[1] ?? null,
                  url: r[12] ?? null,
                  text: String(r[27] ?? "").replace(/<br>/g, "\n"),
                  postedAt: Number.isFinite(postedAt)
                    ? new Date(postedAt).toISOString().slice(0, 10)
                    : null,
                  relativeDate: r[2]?.[0] ?? null,
                  photos: media.filter((m) => m && !m[5]).map((m) => m[0]).filter(Boolean),
                  videos: media
                    .filter((m) => m && m[5])
                    .map((m) => ({ thumbnail: m[0] ?? null, url: m[5] })),
                  ownerResponse: r[4]?.[2] ?? null,
                });
              }
              if (!rows.length || !cursor) break;
              if (out.filter((r) => (r.text || "").trim()).length >= limit) break;
            }
            return out;
          },
          { cid, pages, limit, endpoint: REVIEWS_ENDPOINT, sort: SORT_NEWEST, pageSize: PAGE_SIZE },
        )
      : [];

    const seen = new Set<string>();
    const textOnly = selectReviews(fetched as ScrapedReview[], limit);

    return {
      place: {
        cid,
        placeId: input.placeId ?? null,
        name: meta.title.replace(/\s*-\s*Google Maps$/, ""),
        rating: meta.rating,
        totalReviews: meta.totalReviews,
      },
      reviews: textOnly,
    };
  } finally {
    await browser.close().catch(() => {});
  }
}
