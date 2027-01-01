import { existsSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { buildDigestHtml, buildDigestText } from "@/lib/digest-email";
import type { DigestEmailData } from "@/lib/digest-email";
import type { DigestMetrics, DigestStreak } from "@/lib/weekly-digest";

const makeStreak = (overrides: Partial<DigestStreak> = {}): DigestStreak => ({
  current: 0,
  longest: 0,
  lastCommitDate: null,
  ...overrides,
});

const makeMetrics = (
  overrides: Partial<DigestMetrics> = {}
): DigestMetrics => ({
  streak: makeStreak(),
  weeklyCommits: 0,
  weeklyActiveDays: 0,
  prsThisWeek: 0,
  topLanguages: [],
  topRepos: [],
  ...overrides,
});

const BASE_DATA: Omit<DigestEmailData, "metrics"> = {
  githubLogin: "testuser",
  unsubscribeUrl: "https://devtrack.example/unsubscribe/tok",
  weekLabel: "Week of 1 January 2025",
};

describe("digest-email", () => {
  describe("buildDigestHtml", () => {
    it("returns a string containing the githubLogin", () => {
      const result = buildDigestHtml({ ...BASE_DATA, metrics: null });
      expect(result).toContain("testuser");
    });

    it("returns a string when metrics is null (graceful empty state)", () => {
      const result = buildDigestHtml({ ...BASE_DATA, metrics: null });
      expect(typeof result).toBe("string");
      expect(result.length).toBeGreaterThan(0);
    });

    it("returns a string containing the weekLabel", () => {
      const result = buildDigestHtml({ ...BASE_DATA, metrics: null });
      expect(result).toContain("Week of 1 January 2025");
    });

    it("returns a string containing the unsubscribeUrl", () => {
      const result = buildDigestHtml({ ...BASE_DATA, metrics: null });
      expect(result).toContain("https://devtrack.example/unsubscribe/tok");
    });

    it("renders the streak section when metrics.streak.current > 0", () => {
      const result = buildDigestHtml({
        ...BASE_DATA,
        metrics: makeMetrics({
          streak: makeStreak({ current: 7, longest: 14 }),
        }),
      });
      expect(result).toContain("Streak");
      expect(result).toMatch(/>7<span[^>]*>&nbsp;DAYS</);
      expect(result).toContain("Longest streak: 14 days");
    });

    it("omits the streak section when metrics is null", () => {
      const result = buildDigestHtml({ ...BASE_DATA, metrics: null });
      expect(result).not.toContain("Longest streak");
      expect(result).toContain("numbers aren't ready yet");
    });

    it("renders streak value as 0 when streak.current is 0", () => {
      const result = buildDigestHtml({
        ...BASE_DATA,
        metrics: makeMetrics({ streak: makeStreak({ current: 0 }) }),
      });
      // The HTML always renders the streak section when m is present;
      // the value is 0 rather than the section being hidden.
      expect(result).toMatch(/>0<span[^>]*>&nbsp;DAYS</);
      expect(result).toContain("Longest streak");
    });

    it("leaves a zero streak out of the inbox preview line", () => {
      const result = buildDigestHtml({
        ...BASE_DATA,
        metrics: makeMetrics({
          weeklyCommits: 1,
          prsThisWeek: 0,
          streak: makeStreak({ current: 0 }),
        }),
      });
      expect(result).toContain("1 commit and 0 PRs this week.");
      expect(result).not.toContain("0 days streak");
    });

    it("writes a live streak in the preview line as an N-day streak", () => {
      const result = buildDigestHtml({
        ...BASE_DATA,
        metrics: makeMetrics({
          weeklyCommits: 12,
          prsThisWeek: 2,
          streak: makeStreak({ current: 3 }),
        }),
      });
      expect(result).toContain(
        "12 commits, 2 PRs and a 3-day streak this week."
      );
    });

    it("renders language colours for known languages", () => {
      const result = buildDigestHtml({
        ...BASE_DATA,
        metrics: makeMetrics({
          topLanguages: [{ name: "TypeScript", percentage: 80 }],
        }),
      });
      expect(result).toContain("#3178c6");
    });

    it("renders top languages section when languages are provided", () => {
      const result = buildDigestHtml({
        ...BASE_DATA,
        metrics: makeMetrics({
          topLanguages: [
            { name: "Python", percentage: 60 },
            { name: "JavaScript", percentage: 40 },
          ],
        }),
      });
      expect(result).toContain("Python");
      expect(result).toContain("JavaScript");
    });

    it("renders weekly commits in the activity section", () => {
      const result = buildDigestHtml({
        ...BASE_DATA,
        metrics: makeMetrics({ weeklyCommits: 42 }),
      });
      expect(result).toContain("42");
    });
  });

  describe("buildDigestText", () => {
    it("returns a string containing the githubLogin", () => {
      const result = buildDigestText({ ...BASE_DATA, metrics: null });
      expect(result).toContain("testuser");
    });

    it("returns a string when metrics is null", () => {
      const result = buildDigestText({ ...BASE_DATA, metrics: null });
      expect(typeof result).toBe("string");
      expect(result.length).toBeGreaterThan(0);
    });

    it("contains the streak line when metrics.streak.current > 0", () => {
      const result = buildDigestText({
        ...BASE_DATA,
        metrics: makeMetrics({
          streak: makeStreak({ current: 5, longest: 10 }),
        }),
      });
      expect(result).toContain("streak");
      expect(result).toContain("5");
    });

    it("omits the streak line when streak.current is 0", () => {
      const result = buildDigestText({
        ...BASE_DATA,
        metrics: makeMetrics({ streak: makeStreak({ current: 0 }) }),
      });
      expect(result).not.toContain("Current streak:");
    });

    it("contains weekly commits in activity section when metrics provided", () => {
      const result = buildDigestText({
        ...BASE_DATA,
        metrics: makeMetrics({ weeklyCommits: 12 }),
      });
      expect(result).toContain("12");
      expect(result).toContain("Commits");
    });

    it("contains unsubscribe link", () => {
      const result = buildDigestText({ ...BASE_DATA, metrics: null });
      expect(result).toContain("https://devtrack.example/unsubscribe/tok");
    });
  });
});

describe("buildDigestHtml arcade layout", () => {
  const metrics = {
    streak: { current: 9, longest: null, lastCommitDate: null },
    weeklyCommits: 201,
    weeklyActiveDays: 7,
    prsThisWeek: 79,
    topLanguages: [],
    topRepos: [],
    weeklyRank: { rank: 1, players: 227, tier: "legend" as const },
  };

  it("labels the contribution count as opened PRs in both formats", () => {
    const data = {
      githubLogin: "octocat",
      metrics,
      unsubscribeUrl: "u",
      weekLabel: "November 10, 2026",
    };
    expect(buildDigestHtml(data)).toContain("PRs opened");
    expect(buildDigestText(data)).toContain("PRs opened:   79");
  });

  it("shows the weekly rank and tier, and no emoji anywhere", () => {
    const html = buildDigestHtml({
      githubLogin: "octocat",
      metrics,
      unsubscribeUrl: "u",
      weekLabel: "November 10, 2026",
    });
    expect(html).toContain("1ST");
    expect(html).toContain("of 227");
    expect(html).toContain("TOP 1%");
    expect(html).toContain("trophy-legend.png");
    expect(html).toContain("Legend tier");
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u);
    // U+25B6 turns into a colour emoji on iOS and Gmail; U+25BA stays text.
    expect(html).not.toContain("&#9654;");
    expect(html).not.toContain("Longest streak");
  });

  it("asks for dark everywhere a mail app looks", () => {
    const html = buildDigestHtml({
      githubLogin: "octocat",
      metrics,
      unsubscribeUrl: "u",
      weekLabel: "November 10, 2026",
    });
    expect(html).toContain('<meta name="color-scheme" content="dark">');
    expect(html).toContain(
      '<meta name="supported-color-schemes" content="dark">'
    );
    expect(html.match(/color-scheme:\s*dark/g)).toHaveLength(2);
    expect(html).not.toMatch(/color-scheme[^>]{0,20}light/);
  });

  it("has no text smaller than 14px, and no heading smaller than 22px", () => {
    const html = buildDigestHtml({
      githubLogin: "octocat",
      metrics: {
        ...metrics,
        streak: { current: 9, longest: 40, lastCommitDate: null },
        topLanguages: [{ name: "Go", percentage: 100 }],
        topRepos: [{ name: "a/b", commits: 3, url: "https://github.com/a/b" }],
      },
      unsubscribeUrl: "u",
      weekLabel: "November 10, 2026",
    });
    const sizes = [...html.matchAll(/font-size:(\d+)px/g)].map((m) =>
      Number(m[1])
    );
    // Zero is on spacer cells, which hold no words.
    expect(
      Math.min(...sizes.filter((size) => size > 0))
    ).toBeGreaterThanOrEqual(14);
    const pixel = [...html.matchAll(/'Jersey 10'[^;]*;font-size:(\d+)px/g)];
    expect(pixel.length).toBeGreaterThan(5);
    for (const [, size] of pixel) {
      expect(Number(size)).toBeGreaterThanOrEqual(22);
    }
  });

  it("loads the art from the site's /email folder by default", () => {
    const html = buildDigestHtml({
      githubLogin: "octocat",
      metrics,
      unsubscribeUrl: "u",
      weekLabel: "November 10, 2026",
    });
    const pictures = [...html.matchAll(/src="[^"]*(\/email\/[^"]+)"/g)].map(
      (m) => m[1]
    );
    expect(pictures).toEqual([
      "/email/week-header.png",
      "/email/trophy-legend.png",
      "/email/bit.png",
    ]);
    for (const file of pictures) expect(existsSync(`public${file}`)).toBe(true);
    expect(html).toMatch(/alt="DevTrack weekly high score"/);
  });

  it("keeps the pictures that emails already sent point at", () => {
    const tiers = ["bronze", "silver", "gold", "platinum", "diamond", "legend"];
    for (const file of [
      "digest-header",
      "bit-talk",
      ...tiers.map((tier) => `gem-${tier}`),
    ]) {
      expect(existsSync(`public/email/${file}.png`)).toBe(true);
    }
    for (const tier of tiers) {
      expect(existsSync(`public/email/trophy-${tier}.png`)).toBe(true);
    }
  });

  it("keeps emoji out of the plain-text version too", () => {
    const text = buildDigestText({
      githubLogin: "octocat",
      metrics,
      unsubscribeUrl: "u",
      weekLabel: "November 10, 2026",
    });
    expect(text).toContain("Weekly rank: #1 of 227 · Legend");
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe("figures GitHub couldn't give", () => {
  const data = {
    githubLogin: "octocat",
    metrics: {
      streak: { current: null, longest: null, lastCommitDate: null },
      weeklyCommits: 12,
      weeklyActiveDays: 3,
      prsThisWeek: null,
      topLanguages: [],
      topRepos: [],
    },
    unsubscribeUrl: "https://example.test/u",
    weekLabel: "November 10, 2026",
  };

  it("leaves them out of the HTML instead of showing zero", () => {
    const html = buildDigestHtml(data);
    expect(html).not.toContain("PRs opened");
    expect(html).not.toContain(">Streak<");
    expect(html).not.toMatch(/0 PRs|0 days/);
    expect(html).toContain("12 commits this week.");
  });

  it("leaves them out of the plain text", () => {
    const text = buildDigestText(data);
    expect(text).not.toContain("PRs opened");
    expect(text).not.toContain("streak");
    expect(text).toContain("Commits:      12");
  });
});
