import { describe, expect, it } from "vitest";
import {
  parseClassicTheme,
  renderHallOfFameClassic,
  renderHallOfFameClassicMessage,
} from "@/lib/gamification/hall-of-fame-classic";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

const member: HallOfFameData = {
  login: "octo-dev",
  ranked: true,
  rank: 3,
  total: 466,
  tier: "legend",
  bestTier: "legend",
  score: 975,
  level: 79,
  stats: {
    commits: 4044,
    prs: 396,
    reviews: 856,
    bestStreak: 27,
    openSourcePrs: 7,
    bestRank: 3,
  },
  orgs: [
    { owner: "tensorflow", mergedPrs: 1, maxStars: 200000 },
    { owner: "microsoft", mergedPrs: 6, maxStars: 195000 },
  ],
};

const fresh: HallOfFameData = {
  ...member,
  ranked: false,
  rank: null,
  total: null,
  tier: null,
  level: null,
  stats: {
    commits: 0,
    prs: 0,
    reviews: 0,
    bestStreak: 0,
    openSourcePrs: 0,
    bestRank: null,
  },
  orgs: [],
};

function parse(svg: string) {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
  return doc;
}

const texts = (svg: string) =>
  [...parse(svg).getElementsByTagName("text")].map((t) => t.textContent);

const none = { avatar: null, logos: {} };

describe("renderHallOfFameClassic", () => {
  it("is a calm 800px panel: system fonts, solid colours, no animation", () => {
    const svg = renderHallOfFameClassic(member, none);
    const root = parse(svg).documentElement;
    expect(root.getAttribute("width")).toBe("800");
    expect(root.getAttribute("font-family")).toContain("-apple-system");
    expect(svg).not.toMatch(
      /<animate|@import|@font-face|<script|<use |Gradient|feGaussianBlur/
    );
  });

  it("states the numbers plainly", () => {
    const t = texts(renderHallOfFameClassic(member, none));
    expect(t).toContain("octo-dev");
    expect(t).toContain("HALL OF FAME · DEVTRACK.LIVE");
    expect(t).toContain("LV 79 · RANK #3 / 466 · 24/36 TIERS");
    expect(t).toContain("LEGEND TIER");
    expect(t).toContain("4,044");
    expect(t).toContain("PLATINUM");
    expect(t).toContain("Next: Diamond 5,000");
    expect(t).toContain("61%");
    expect(t).toContain("27");
    expect(t).toContain("days");
    expect(t).toContain("Next: Legend #1");
    expect(t).toContain("All tiers reached");
    expect(t).toContain("REVIEWS");
    expect(t).toContain("tensorflow");
    expect(t).toContain("Contributed to projects with 1,000+ stars");
  });

  it("drops the tracks a member hides and still fills the card", () => {
    const { commits: _c, bestStreak: _s, ...stats } = member.stats;
    const svg = renderHallOfFameClassic(
      { ...member, stats },
      { avatar: null, logos: {} }
    );
    parse(svg);
    expect(svg).toContain("of 24 tiers");
    expect(svg).not.toMatch(/Commits:|Best streak:/);
    const t = texts(svg);
    expect(t).not.toContain("COMMITS");
    expect(t).not.toContain("BEST STREAK");
    expect(t).toContain("PULL REQUESTS");
    // Two rows of two, each as wide as the card allows.
    const panels = [...parse(svg).getElementsByTagName("rect")].filter(
      (r) => r.getAttribute("height") === "108"
    );
    expect(panels.map((r) => r.getAttribute("width"))).toEqual(
      Array(4).fill("374")
    );
  });

  it("fills each bar by progress towards the next tier", () => {
    const svg = renderHallOfFameClassic(member, none);
    // Commits 4,044 sit 61.76% of the way from Platinum 2,500 to Diamond
    // 5,000; the bar is 213px wide, so the fill is 132px in Platinum.
    const fills = [...parse(svg).getElementsByTagName("rect")].filter(
      (r) => r.getAttribute("height") === "8" && !r.getAttribute("fill-opacity")
    );
    expect(fills[0].getAttribute("width")).toBe(
      String(Math.round(213.33 * ((4044 - 2500) / 2500)))
    );
    expect(fills[0].getAttribute("fill")).toBe("#5fe0cf");
  });

  it("marks tracks that haven't started as not yet earned", () => {
    const t = texts(renderHallOfFameClassic(fresh, none));
    expect(t.filter((x) => x === "LOCKED")).toHaveLength(6);
    expect(t).toContain("0/36 TIERS");
    expect(t).not.toContain("LEGEND TIER");
    expect(t).toContain("No merges into 1,000+ star projects yet");
  });

  it("clips inline images and never links out", () => {
    const svg = renderHallOfFameClassic(member, {
      avatar: PNG,
      logos: { tensorflow: PNG, microsoft: null },
    });
    const doc = parse(svg);
    expect(doc.getElementsByTagName("image")).toHaveLength(2);
    for (const m of svg.matchAll(/href="([^"]*)"/g)) {
      expect(m[1]).toMatch(/^data:image\//);
    }
    const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("escapes names that reach the markup", () => {
    const svg = renderHallOfFameClassic(
      {
        ...member,
        login: "a<b",
        orgs: [{ owner: "<b>", mergedPrs: 1, maxStars: 2000 }],
      },
      { avatar: 'data:x"><script>', logos: {} }
    );
    parse(svg);
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("<b>");
  });

  it("names the project owners without any PR counts", () => {
    const svg = renderHallOfFameClassic(member, none);
    const t = texts(svg);
    expect(t).toContain("microsoft");
    expect(t.some((x) => /\bPRs?\b/.test(x ?? ""))).toBe(false);
    expect(svg).toContain(
      "Contributed to 1k+ star projects: tensorflow, microsoft."
    );
  });

  it("caps the chips at two rows and counts the rest", () => {
    const orgs = Array.from({ length: 25 }, (_, i) => ({
      owner: `org${i}`,
      mergedPrs: 1,
      maxStars: 2000,
    }));
    const svg = renderHallOfFameClassic(
      { ...member, orgs },
      {
        avatar: null,
        logos: Object.fromEntries(orgs.map((o) => [o.owner, PNG])),
      }
    );
    const shown = parse(svg).getElementsByTagName("image").length;
    expect(shown).toBeGreaterThan(6);
    expect(shown).toBeLessThan(25);
    expect(texts(svg)).toContain(`+${25 - shown} more`);
    // Every chip stays inside the card.
    for (const r of parse(svg).getElementsByTagName("rect")) {
      const right =
        Number(r.getAttribute("x") ?? 0) + Number(r.getAttribute("width") ?? 0);
      expect(right).toBeLessThanOrEqual(800);
    }
  });

  it("has dark and light palettes, dark by default", () => {
    expect(renderHallOfFameClassic(member, none)).toContain('fill="#0b0d12"');
    expect(renderHallOfFameClassic(member, none, "light")).toContain(
      'fill="#f1f3f7"'
    );
  });
});

describe("parseClassicTheme / message", () => {
  it("defaults to dark", () => {
    expect(parseClassicTheme("light")).toBe("light");
    expect(parseClassicTheme("arcade")).toBe("dark");
    expect(parseClassicTheme(null)).toBe("dark");
  });

  it("renders a short message card", () => {
    const svg = renderHallOfFameClassicMessage("No public DevTrack profile");
    expect(texts(svg)).toContain("No public DevTrack profile");
  });
});
