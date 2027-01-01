import { describe, expect, it, vi } from "vitest";
import { useSession } from "next-auth/react";
import { findGuide, GUIDES } from "@/content/guides";
import { renderToStaticMarkup } from "react-dom/server";
import { FAQ } from "@/content/faq";
import { SELF_MERGED_PR_CREDIT, XP_PER } from "@/lib/gamification/scoring";

vi.mock("next-auth/react", () => ({
  useSession: vi.fn(() => ({ data: null })),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => {
    const translations: Record<string, string> = {
      copyReadmeSnippet: "Copy README snippet",
      copyMarkdownFailed: "Failed to copy Markdown. Please copy it manually.",
    };
    return translations[key] ?? key;
  },
}));

describe("github-stats-readme guide (#4982)", () => {
  it("shows the placeholder and sign-in prompt when signed out", () => {
    const guide = findGuide("github-stats-readme");
    expect(guide).toBeDefined();

    const html = renderToStaticMarkup(guide!.body() as any);

    expect(html).toContain("YOUR_LOGIN");
    expect(html).toContain(
      'href="/auth/signin?callbackUrl=%2Fguides%2Fgithub-stats-readme"'
    );
    expect(html).not.toContain("Copy README snippet");
  });

  it("fills in and URL-encodes the signed-in GitHub login", () => {
    const guide = findGuide("github-stats-readme");
    expect(guide).toBeDefined();

    vi.mocked(useSession).mockReturnValue({
      data: { githubLogin: "Ashu R+Dev" },
    } as any);
    const html = renderToStaticMarkup(guide!.body() as any);

    expect(html).toContain("user=Ashu%20R%2BDev");
    expect(html).toContain("/u/Ashu%20R%2BDev");
    expect(html).toContain("Copy README snippet");
    expect(html).not.toContain("YOUR_LOGIN");
  });
});

describe("pull-request-checklist guide (#3801)", () => {
  it("exists and is registered in GUIDES list", () => {
    const guide = findGuide("pull-request-checklist");
    expect(guide).toBeDefined();
    expect(guide?.title).toBe(
      "Writing a pull request maintainers want to merge"
    );
    expect(GUIDES.some((g) => g.slug === "pull-request-checklist")).toBe(true);
  });

  it("has a description under 160 characters", () => {
    const guide = findGuide("pull-request-checklist");
    expect(guide?.description.length).toBeLessThanOrEqual(160);
    expect(guide?.description.length).toBeGreaterThan(50);
  });

  it("has between 2 and 4 FAQ entries", () => {
    const guide = findGuide("pull-request-checklist");
    expect(guide?.faq.length).toBeGreaterThanOrEqual(2);
    expect(guide?.faq.length).toBeLessThanOrEqual(4);
    for (const item of guide?.faq ?? []) {
      expect(item.q).toBeTruthy();
      expect(item.a).toBeTruthy();
    }
  });

  it("renders body with word count between 700 and 1200 words", () => {
    const guide = findGuide("pull-request-checklist");
    expect(guide).toBeDefined();
    const html = renderToStaticMarkup(guide!.body() as any);
    const text = html
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const words = text.split(" ").filter(Boolean);
    expect(words.length).toBeGreaterThanOrEqual(700);
    expect(words.length).toBeLessThanOrEqual(1200);
  });

  it("links to GitHub documentation and internal DevTrack guides", () => {
    const guide = findGuide("pull-request-checklist");
    const html = renderToStaticMarkup(guide!.body() as any);
    expect(html).toContain("https://docs.github.com");
    expect(html).toContain("/guides/devtrack-score");
    expect(html).toContain("/guides/github-activity-tracker");
  });
});

describe("first-open-source-issue guide (#3800)", () => {
  it("exists and is registered in GUIDES list", () => {
    const guide = findGuide("first-open-source-issue");
    expect(guide).toBeDefined();
    expect(guide?.title).toBe("How to pick your first open-source issue");
    expect(GUIDES.some((g) => g.slug === "first-open-source-issue")).toBe(true);
  });

  it("has a description under 160 characters", () => {
    const guide = findGuide("first-open-source-issue");
    expect(guide?.description.length).toBeLessThanOrEqual(160);
    expect(guide?.description.length).toBeGreaterThan(50);
  });

  it("has between 2 and 4 FAQ entries", () => {
    const guide = findGuide("first-open-source-issue");
    expect(guide?.faq.length).toBeGreaterThanOrEqual(2);
    expect(guide?.faq.length).toBeLessThanOrEqual(4);
    for (const item of guide?.faq ?? []) {
      expect(item.q).toBeTruthy();
      expect(item.a).toBeTruthy();
    }
  });

  it("renders body with word count between 700 and 1200 words", () => {
    const guide = findGuide("first-open-source-issue");
    expect(guide).toBeDefined();
    const html = renderToStaticMarkup(guide!.body() as any);
    const text = html
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const words = text.split(" ").filter(Boolean);
    expect(words.length).toBeGreaterThanOrEqual(700);
    expect(words.length).toBeLessThanOrEqual(1200);
  });

  it("links to GitHub documentation and internal DevTrack guides", () => {
    const guide = findGuide("first-open-source-issue");
    const html = renderToStaticMarkup(guide!.body() as any);
    expect(html).toContain("https://docs.github.com");
    expect(html).toContain("/guides/devtrack-score");
    expect(html).toContain("/guides/pull-request-checklist");
  });
});

describe("code-review-for-beginners guide (#3802)", () => {
  it("exists and is registered in GUIDES list", () => {
    const guide = findGuide("code-review-for-beginners");
    expect(guide).toBeDefined();
    expect(guide?.title).toBe(
      "Reviewing other people's pull requests (and why it grows your profile)"
    );
    expect(GUIDES.some((g) => g.slug === "code-review-for-beginners")).toBe(
      true
    );
  });

  it("has a description under 160 characters and 2–4 FAQs", () => {
    const guide = findGuide("code-review-for-beginners");
    expect(guide?.description.length).toBeLessThanOrEqual(160);
    expect(guide?.faq.length).toBeGreaterThanOrEqual(2);
    expect(guide?.faq.length).toBeLessThanOrEqual(4);
  });

  it("renders a 700–1,200 word guide with GitHub and DevTrack references", () => {
    const guide = findGuide("code-review-for-beginners");
    expect(guide).toBeDefined();
    const html = renderToStaticMarkup(guide!.body() as any);
    const text = html
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const words = text.split(" ").filter(Boolean);
    expect(words.length).toBeGreaterThanOrEqual(700);
    expect(words.length).toBeLessThanOrEqual(1200);
    expect(html).toContain(
      "https://docs.github.com/en/account-and-profile/reference/profile-contributions-reference"
    );
    expect(html).toContain("standalone repository");
    expect(html).toContain("/guides/devtrack-score");
    expect(html).toContain("/guides/pull-request-checklist");
    expect(html).toContain("15 XP per review");
  });
});
describe("github-badges-on-your-website guide (#3803)", () => {
  it("exists and is registered in GUIDES with valid metadata", () => {
    const guide = findGuide("github-badges-on-your-website");
    expect(guide).toBeDefined();
    expect(guide?.title).toBe("Show your GitHub stats on your portfolio site");
    expect(
      GUIDES.some((item) => item.slug === "github-badges-on-your-website")
    ).toBe(true);
    expect(guide?.description.length).toBeLessThanOrEqual(160);
    expect(guide?.description.length).toBeGreaterThan(50);
    expect(guide?.published).toBe("2026-11-29");
    expect(guide?.updated).toBe("2026-11-29");
  });

  it("has between 2 and 4 complete FAQ entries", () => {
    const guide = findGuide("github-badges-on-your-website");
    expect(guide?.faq.length).toBeGreaterThanOrEqual(2);
    expect(guide?.faq.length).toBeLessThanOrEqual(4);
    for (const item of guide?.faq ?? []) {
      expect(item.q.trim().length).toBeGreaterThan(0);
      expect(item.a.trim().length).toBeGreaterThan(0);
    }
  });

  it("renders a practical 700 to 1200 word guide", () => {
    const guide = findGuide("github-badges-on-your-website");
    expect(guide).toBeDefined();
    const html = renderToStaticMarkup(guide!.body() as any);
    const text = html
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const words = text.split(" ").filter(Boolean);
    expect(words.length).toBeGreaterThanOrEqual(700);
    expect(words.length).toBeLessThanOrEqual(1200);
  });

  it("documents the real DevTrack badge routes, cache policy, and related guides", () => {
    const guide = findGuide("github-badges-on-your-website");
    const html = renderToStaticMarkup(guide!.body() as any);
    expect(html).toContain("/api/badge/streak-shield?user=YOUR_LOGIN");
    expect(html).toContain("/api/badge/commits?user=YOUR_LOGIN");
    expect(html).toContain("/api/badge/rank?user=YOUR_LOGIN");
    expect(html).toContain("s-maxage=3600");
    expect(html).toContain("s-maxage=1800");
    expect(html).toContain("https://docs.github.com");
    expect(html).toContain("/guides/github-stats-readme");
    expect(html).toContain("/guides/github-activity-tracker");
  });
});

// Guides quote XP values in prose. They must match the scoring code: the
// PR checklist guide once promised 50 XP per pull request while
// XP_PER.pr is 40, and that answer is published as FAQ structured data and
// in /llms-full.txt.
describe("XP values quoted in the guides and FAQ", () => {
  const allowed = new Set<number>(Object.values(XP_PER));

  function guideTexts(): Array<{ where: string; text: string }> {
    const texts: Array<{ where: string; text: string }> = [];
    for (const guide of GUIDES) {
      const html = renderToStaticMarkup(guide.body() as any);
      texts.push({
        where: `${guide.slug} (body)`,
        text: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "),
      });
      for (const item of guide.faq) {
        texts.push({
          where: `${guide.slug} (FAQ)`,
          text: `${item.q} ${item.a}`,
        });
      }
    }
    for (const item of FAQ) {
      texts.push({ where: "homepage FAQ", text: `${item.q} ${item.a}` });
    }
    return texts;
  }

  it("only quotes the XP values the scoring code awards", () => {
    const wrong: string[] = [];
    for (const { where, text } of guideTexts()) {
      for (const match of text.matchAll(
        /(\d[\d,]*)\s*(?:lifetime\s+)?XP\b/gi
      )) {
        const value = Number(match[1].replace(/,/g, ""));
        if (!allowed.has(value)) wrong.push(`${where}: "${match[0]}"`);
      }
    }
    expect(wrong).toEqual([]);
  });

  // Score v2 (#4197): on the week and month boards Impact counts merged PRs
  // only, and ones nobody else merged or approved get SELF_MERGED_PR_CREDIT.
  // All time and the PRs board still count every PR opened.
  it("quotes the self-merged PR credit from scoring.ts", () => {
    const quoted = guideTexts().flatMap(({ where, text }) =>
      [...text.matchAll(/(\d+)% (?:credit|of a unit)/g)].map((m) => ({
        where,
        value: Number(m[1]),
      }))
    );
    expect(quoted.length).toBeGreaterThan(0);
    for (const { where, value } of quoted)
      expect({ where, value }).toEqual({
        where,
        value: SELF_MERGED_PR_CREDIT * 100,
      });
  });

  it("does not say every pull request opened counts toward Impact", () => {
    const claims = guideTexts().filter(({ text }) =>
      /(?:every|each) (?:pull request|PR) you open counts toward (?:the )?Impact|pull requests contribute one unit each/i.test(
        text
      )
    );
    expect(claims.map((c) => c.where)).toEqual([]);
  });

  it("does not say pull requests must be merged to earn XP", () => {
    const claims = guideTexts().filter(({ text }) =>
      /merged pull requests? (?:awards?|earns?|provid)|each merged pull request awards/i.test(
        text
      )
    );
    expect(claims.map((c) => c.where)).toEqual([]);
  });
});
