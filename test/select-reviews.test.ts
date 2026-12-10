import { describe, expect, it } from "vitest";
import { selectReviews, type ScrapedReview } from "../src/scraper/places";

function review(partial: Partial<ScrapedReview> = {}): ScrapedReview {
  return {
    reviewId: crypto.randomUUID(),
    author: "someone",
    avatar: null,
    rating: 5,
    url: null,
    text: "text",
    postedAt: "2026-01-01",
    relativeDate: "a day ago",
    photos: [],
    videos: [],
    ownerResponse: null,
    ...partial,
  };
}

describe("selectReviews", () => {
  it("drops reviews without text", () => {
    const out = selectReviews(
      [review({ text: "keep" }), review({ text: "   " }), review({ text: "" })],
      10,
    );
    expect(out).toHaveLength(1);
    expect(out[0].text).toBe("keep");
  });

  it("sorts rating desc, then date desc", () => {
    const out = selectReviews(
      [
        review({ rating: 4, postedAt: "2026-02-01" }),
        review({ rating: 5, postedAt: "2025-01-01" }),
        review({ rating: 5, postedAt: "2026-03-01" }),
        review({ rating: 3, postedAt: "2026-04-01" }),
      ],
      10,
    );
    expect(out.map((r) => [r.rating, r.postedAt])).toEqual([
      [5, "2026-03-01"],
      [5, "2025-01-01"],
      [4, "2026-02-01"],
      [3, "2026-04-01"],
    ]);
  });

  it("dedupes by reviewId and caps at the limit", () => {
    const dup = review({ reviewId: "same" });
    const out = selectReviews([dup, { ...dup }, review(), review()], 2);
    expect(out).toHaveLength(2);
    expect(new Set(out.map((r) => r.reviewId)).size).toBe(2);
  });
});
