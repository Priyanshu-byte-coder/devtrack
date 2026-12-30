import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@/components/ApiDocsClient", () => ({ default: () => null }));

import { INDEXNOW_KEY, indexNowPayload } from "@/lib/indexnow";
import {
  TOP_COUNTRIES,
  TOP_LANGUAGES,
  boardQuery,
  findTopCountry,
} from "@/lib/top-developers";
import { GUIDES } from "@/content/guides";

describe("indexNowPayload", () => {
  it("makes paths absolute, dedupes and keeps our host only", () => {
    const payload = indexNowPayload([
      "/u/octocat",
      "/u/octocat",
      "https://devtrack.live/top",
      "https://evil.example/x",
    ]);
    expect(payload.urlList).toEqual([
      "https://devtrack.live/u/octocat",
      "https://devtrack.live/top",
    ]);
    expect(payload.keyLocation).toBe(
      `https://devtrack.live/${INDEXNOW_KEY}.txt`
    );
  });
});

describe("top developer boards", () => {
  it("queries languages and countries, quoting multi-word values", () => {
    expect(boardQuery(TOP_LANGUAGES[0])).toBe(
      "language:JavaScript type:user followers:>100 sort:followers-desc"
    );
    expect(boardQuery(findTopCountry("india")!)).toBe(
      "location:India type:user followers:>100 sort:followers-desc"
    );
    expect(boardQuery(findTopCountry("united-states")!)).toContain(
      'location:"United States"'
    );
  });

  it("has unique, URL-safe country slugs", () => {
    const slugs = TOP_COUNTRIES.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) expect(slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });
});

describe("guides", () => {
  it("have unique slugs, dates and quick answers", () => {
    const slugs = GUIDES.map((g) => g.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const guide of GUIDES) {
      expect(guide.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(guide.description.length).toBeLessThanOrEqual(170);
      expect(guide.updated >= guide.published).toBe(true);
      expect(guide.faq.length).toBeGreaterThan(0);
    }
  });

  it("have search titles that fit a result without being cut off", () => {
    // The layout's template appends " · DevTrack" (11 characters); Google
    // cuts titles off at about 60.
    for (const guide of GUIDES) {
      const tabTitle = `${guide.seoTitle ?? guide.title} · DevTrack`;
      expect(tabTitle.length, guide.slug).toBeLessThanOrEqual(60);
    }
  });
});

describe("llms.txt", () => {
  it("lists every guide and every top board, so it can't go stale", async () => {
    const { llmsTxt, llmsFullTxt } = await import("@/lib/seo/llms");
    for (const text of [llmsTxt(), llmsFullTxt()]) {
      for (const guide of GUIDES)
        expect(text).toContain(`/guides/${guide.slug})`);
      for (const language of TOP_LANGUAGES)
        expect(text).toContain(`/top/${language.slug})`);
      for (const country of TOP_COUNTRIES)
        expect(text).toContain(`/top/country/${country.slug})`);
    }
  });

  it("puts every answer in the full version", async () => {
    const { llmsFullTxt } = await import("@/lib/seo/llms");
    const { FAQ } = await import("@/content/faq");
    const full = llmsFullTxt();
    for (const item of [...FAQ, ...GUIDES.flatMap((g) => g.faq)])
      expect(full).toContain(item.a);
  });

  it("starts with the site name and summary, as the convention asks", async () => {
    const { llmsTxt } = await import("@/lib/seo/llms");
    const lines = llmsTxt().split("\n");
    expect(lines[0]).toBe("# DevTrack");
    expect(lines[2]).toMatch(/^> DevTrack is a free, open-source/);
  });
});

describe("Year in Code landing", () => {
  it("features the ending year from November, the last full year before", async () => {
    const { recapYear } = await import("@/content/wrapped");
    expect(recapYear(new Date("2026-11-01T00:00:00Z"))).toBe(2026);
    expect(recapYear(new Date("2026-12-31T23:00:00Z"))).toBe(2026);
    expect(recapYear(new Date("2027-01-10T00:00:00Z"))).toBe(2026);
    expect(recapYear(new Date("2027-10-31T00:00:00Z"))).toBe(2026);
  });

  it("signs in and lands on that year's recap", async () => {
    const { wrappedSignInHref } = await import("@/content/wrapped");
    const href = wrappedSignInHref(2026);
    const callback = new URL(href, "https://devtrack.live").searchParams.get(
      "callbackUrl"
    );
    expect(callback).toBe("/wrapped?year=2026");
  });
});

describe("api-docs page metadata", () => {
  it("has its own title, description, canonical and share card", async () => {
    const { metadata } = await import("@/app/api-docs/page");
    expect(metadata.title).toBe("API docs");
    expect(metadata.description).toContain("DevTrack API");
    expect(metadata.alternates?.canonical).toBe("/api-docs");
    expect(metadata.openGraph?.url).toBe("/api-docs");
    expect(metadata.openGraph?.title).toBe("DevTrack API docs");
  });
});
