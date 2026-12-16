import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  lastSevenDays,
  renderCommitsBadge,
  renderOpenSourceBadge,
  renderStreakBadge,
  type OpenSourceBadgeData,
} from "@/lib/gamification/stat-badge";

// Records every string drawn with the pixel font, so tests can check that a
// badge only uses characters the font has (anything else renders as "?").
const drawn = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/gamification/pixel-font", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/gamification/pixel-font")>();
  return {
    ...actual,
    pixelTextPath: (t: string, x: number, y: number, scale: number) => {
      drawn.push(t);
      return actual.pixelTextPath(t, x, y, scale);
    },
  };
});

function title(svg: string) {
  return svg.match(/<title>(.*?)<\/title>/)?.[1];
}

describe("renderStreakBadge", () => {
  const week = [true, true, false, true, true, true, true];

  it("describes the streak for screen readers", () => {
    const svg = renderStreakBadge({
      state: "ok",
      current: 12,
      longest: 40,
      currentLowerBound: false,
      bestLowerBound: false,
      lastWeek: week,
    });
    expect(svg).toMatch(/^<svg [^>]*role="img"/);
    expect(title(svg)).toBe("DevTrack: 12-day streak, best 40 days");
  });

  it("marks capped history as a lower bound", () => {
    const svg = renderStreakBadge({
      state: "ok",
      current: 1,
      longest: 1,
      currentLowerBound: true,
      bestLowerBound: true,
      lastWeek: week,
    });
    expect(title(svg)).toBe("DevTrack: 1+-day streak, best 1+ day");
  });

  it("lights one cell per active day of the last week", () => {
    const svg = renderStreakBadge({
      state: "ok",
      current: 4,
      longest: 9,
      currentLowerBound: false,
      bestLowerBound: false,
      lastWeek: week,
    });
    expect(svg.match(/fill="#ff7a1a"><animate/g)).toHaveLength(6);
  });

  it("goes cold and still at zero", () => {
    const svg = renderStreakBadge({
      state: "ok",
      current: 0,
      longest: 9,
      currentLowerBound: false,
      bestLowerBound: false,
      lastWeek: Array(7).fill(false),
    });
    expect(svg).not.toContain("#ff7a1a");
    expect(svg).not.toContain("<animate");
  });

  it("has syncing and error states", () => {
    expect(title(renderStreakBadge({ state: "syncing" }))).toContain("syncing");
    expect(title(renderStreakBadge({ state: "error" }))).toContain(
      "unavailable"
    );
  });

  it("only uses finite animations", () => {
    const svg = renderStreakBadge({
      state: "ok",
      current: 30,
      longest: 30,
      currentLowerBound: false,
      bestLowerBound: false,
      lastWeek: week,
    });
    expect(svg).not.toContain("indefinite");
  });
});

describe("renderCommitsBadge", () => {
  it("names the count and month", () => {
    const svg = renderCommitsBadge({
      state: "ok",
      commits: 1234,
      month: 10,
      year: 2026,
      monthProgress: 0.1,
    });
    expect(title(svg)).toBe("DevTrack: 1,234 commits in Nov 2026");
    expect(svg).not.toContain("indefinite");
  });

  it("uses the singular for one commit", () => {
    const svg = renderCommitsBadge({
      state: "ok",
      commits: 1,
      month: 0,
      year: 2027,
      monthProgress: 1,
    });
    expect(title(svg)).toBe("DevTrack: 1 commit in Jan 2027");
  });

  it("has an error state", () => {
    expect(title(renderCommitsBadge({ state: "error" }))).toContain(
      "unavailable"
    );
  });
});

describe("lastSevenDays", () => {
  it("ends today and crosses month boundaries", () => {
    expect(lastSevenDays("2026-11-03")).toEqual([
      "2026-10-28",
      "2026-10-29",
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
      "2026-11-02",
      "2026-11-03",
    ]);
  });
});

describe("renderOpenSourceBadge", () => {
  const FONT = /^[A-Z0-9 #\-/.,:+^?]*$/;

  beforeEach(() => {
    drawn.length = 0;
  });

  function width(svg: string) {
    return Number(svg.match(/^<svg [^>]*width="(\d+)"/)?.[1]);
  }

  it.each<[string, OpenSourceBadgeData]>([
    ["ok", { state: "ok", orgs: 3, mergedPrs: 1234 }],
    ["zero", { state: "ok", orgs: 0, mergedPrs: 0 }],
    ["error", { state: "error" }],
    ["rate-limited", { state: "rate-limited" }],
  ])("draws a 64px arcade panel with no external refs (%s)", (_name, data) => {
    const svg = renderOpenSourceBadge(data);
    expect(svg).toMatch(/^<svg [^>]*height="64" viewBox="0 0 \d+ 64"/);
    expect(width(svg)).toBeGreaterThan(64);
    expect(svg).not.toMatch(/href|<image|<text|url\((?!#panel\))/);
    expect(svg).not.toContain("indefinite");
    expect(drawn.length).toBeGreaterThan(0);
    for (const t of drawn) expect(t).toMatch(FONT);
  });

  it("names the orgs and merged PRs for screen readers", () => {
    const svg = renderOpenSourceBadge({
      state: "ok",
      orgs: 3,
      mergedPrs: 1234,
    });
    expect(title(svg)).toBe(
      "DevTrack: merged into 3 orgs (1k+ stars), 1,234 merged PRs"
    );
    expect(drawn).toEqual(
      expect.arrayContaining(["DEVTRACK", "3", "ORGS", "MERGED PRS", "1,234"])
    );
  });

  it("uses the singular for one org and one PR", () => {
    const svg = renderOpenSourceBadge({ state: "ok", orgs: 1, mergedPrs: 1 });
    expect(title(svg)).toBe(
      "DevTrack: merged into 1 org (1k+ stars), 1 merged PR"
    );
    expect(drawn).toContain("ORG");
  });

  it("lights one cell per org, capped at six", () => {
    const cells = (orgs: number) =>
      renderOpenSourceBadge({ state: "ok", orgs, mergedPrs: orgs }).match(
        /fill="#4ade80"><animate/g
      ) ?? [];
    expect(cells(2)).toHaveLength(2);
    expect(cells(40)).toHaveLength(6);
  });

  it("goes unlit and still with no qualifying merges", () => {
    const svg = renderOpenSourceBadge({ state: "ok", orgs: 0, mergedPrs: 0 });
    expect(title(svg)).toBe(
      "DevTrack: merged into 0 orgs (1k+ stars), 0 merged PRs"
    );
    expect(drawn).toEqual(
      expect.arrayContaining(["0", "ORGS", "NO MERGES YET"])
    );
    expect(svg).not.toContain("#4ade80");
    expect(svg).not.toContain("<animate");
    expect(svg).not.toContain("clip-path");
  });

  it("has an error state", () => {
    const svg = renderOpenSourceBadge({ state: "error" });
    expect(title(svg)).toBe("DevTrack open source: unavailable");
    expect(drawn).toContain("OPEN SOURCE UNAVAILABLE");
  });
});
