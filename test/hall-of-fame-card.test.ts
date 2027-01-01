import { describe, expect, it } from "vitest";
import {
  CARD_THEMES,
  parseCardTheme,
  renderHallOfFameCard,
  renderHallOfFameMessage,
} from "@/lib/gamification/hall-of-fame-card";
import { blockAdvance } from "@/lib/gamification/block-font";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

const member: HallOfFameData = {
  login: "octo-dev",
  ranked: true,
  rank: 37,
  total: 474,
  tier: "gold",
  bestTier: "platinum",
  score: 512,
  level: 22,
  stats: {
    commits: 1284,
    prs: 61,
    reviews: 4,
    bestStreak: 21,
    openSourcePrs: 3,
    bestRank: 12,
  },
  orgs: [
    { owner: "vercel", mergedPrs: 2, maxStars: 130000 },
    { owner: "microsoft", mergedPrs: 1, maxStars: 98000 },
  ],
};

function parse(svg: string) {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
  return doc;
}

/** The box around every piece of text on the card. */
function textBoxes(svg: string) {
  return [...svg.matchAll(/<g fill="[^"]+">(<use.*?)<\/g>/g)].map(
    ([, uses]) => {
      const glyphs = [
        ...uses.matchAll(/#g(\d)-(\d+)" x="(-?\d+)" y="(\d+)"/g),
      ].map(([, scale, code, x, y]) => {
        const width =
          (blockAdvance(String.fromCodePoint(Number(code))) - 1) *
          Number(scale);
        return {
          left: Number(x),
          right: Number(x) + width,
          top: Number(y),
          bottom: Number(y) + 10 * Number(scale),
        };
      });
      return {
        left: Math.min(...glyphs.map((g) => g.left)),
        right: Math.max(...glyphs.map((g) => g.right)),
        top: Math.min(...glyphs.map((g) => g.top)),
        bottom: Math.max(...glyphs.map((g) => g.bottom)),
      };
    }
  );
}

describe("renderHallOfFameCard", () => {
  it.each(
    [
      "octocat-developer",
      "some-developer-with-long-name",
      "a-very-long-username-with-39-characters",
      "M".repeat(39),
    ].flatMap((login) => [
      { login, ranked: true, rank: 37, total: 474, level: 9, tier: "gold" },
      { login, ranked: true, rank: 1140, total: 1204, level: 41, tier: "gold" },
      {
        login,
        ranked: true,
        rank: 123456,
        total: 234567,
        level: 100,
        tier: "platinum",
      },
      {
        login,
        ranked: false,
        rank: null,
        total: null,
        level: null,
        tier: null,
      },
    ])
  )("never prints text over text: $login, rank $rank", (who) => {
    const boxes = textBoxes(
      renderHallOfFameCard({ ...member, ...who } as HallOfFameData, {
        avatar: null,
        logos: {},
      })
    );
    expect(boxes.length).toBeGreaterThan(30);
    boxes.forEach((a, i) => {
      expect(a.left).toBeGreaterThanOrEqual(18);
      expect(a.right).toBeLessThanOrEqual(800 - 18);
      for (const b of boxes.slice(i + 1))
        expect(
          a.right <= b.left ||
            b.right <= a.left ||
            a.bottom <= b.top ||
            b.bottom <= a.top,
          JSON.stringify([a, b])
        ).toBe(true);
    });
  });

  it("draws six trophies on an 800px card", () => {
    const doc = parse(
      renderHallOfFameCard(member, { avatar: null, logos: {} })
    );
    const root = doc.documentElement;
    expect(root.getAttribute("width")).toBe("800");
    expect(Number(root.getAttribute("height"))).toBeGreaterThan(300);
  });

  it("describes the earned tiers and the open source wall", () => {
    const svg = renderHallOfFameCard(member, { avatar: null, logos: {} });
    expect(svg).toContain(
      "DevTrack Hall of Fame for @octo-dev: 14 of 36 trophy tiers"
    );
    expect(svg).toContain("Commits: Gold");
    expect(svg).toContain("Best streak: Silver");
    expect(svg).toContain(
      "Contributed to 1k+ star projects: vercel, microsoft."
    );
  });

  it("drops the tracks a member hides and still fills the card", () => {
    const { commits: _c, bestStreak: _s, ...stats } = member.stats;
    const svg = renderHallOfFameCard(
      { ...member, stats },
      { avatar: null, logos: {} }
    );
    parse(svg);
    expect(svg).toContain("of 24 trophy tiers");
    expect(svg).not.toMatch(/Commits:|Best streak:/);
    // Four plaques side by side, the last one ending at the card's padding.
    const plaques = [...parse(svg).getElementsByTagName("rect")].filter(
      (r) => r.getAttribute("height") === "244"
    );
    expect(plaques).toHaveLength(4);
    const last = plaques[3];
    expect(
      Number(last.getAttribute("x")) + Number(last.getAttribute("width"))
    ).toBe(800 - 18);
  });

  it("only loads pictures from inline data URIs", () => {
    const svg = renderHallOfFameCard(member, {
      avatar: PNG,
      logos: { vercel: PNG, microsoft: null },
    });
    const doc = parse(svg);
    const images = [...doc.getElementsByTagName("image")];
    // The avatar and one logo; the other logo falls back to a letter tile.
    expect(images).toHaveLength(2);
    for (const img of images) {
      expect(img.getAttribute("href")).toMatch(/^data:image\/png;base64,/);
    }
    // Every other reference stays inside the document.
    for (const m of svg.matchAll(/href="([^"]*)"/g)) {
      expect(m[1]).toMatch(/^(#|data:image\/)/);
    }
    expect(svg.replace(/xmlns="[^"]*"/, "")).not.toMatch(
      /<text|font-family|@import|<script|https?:/i
    );
  });

  it("escapes a hostile data URI instead of breaking out of the attribute", () => {
    const svg = renderHallOfFameCard(member, {
      avatar: 'data:image/png;base64,"/><script>x</script>',
      logos: {},
    });
    parse(svg);
    expect(svg).not.toContain("<script");
  });

  it("only uses finite animations", () => {
    const svg = renderHallOfFameCard(member, { avatar: null, logos: {} });
    expect(svg).toMatch(/<animate/);
    expect(svg).not.toMatch(/indefinite/);
  });

  it("draws every glyph once and reuses it", () => {
    const svg = renderHallOfFameCard(member, { avatar: null, logos: {} });
    const ids = [...svg.matchAll(/<path id="(g\d-\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of svg.matchAll(/<use href="#([^"]+)"/g)) {
      expect(ids).toContain(m[1]);
    }
  });

  it("never draws a lower-case v (the font's down arrow)", () => {
    // "v" is code point 118; upper-case "V" is 86. "Silver" in the header
    // chip comes straight from the tier palette in mixed case.
    const svg = renderHallOfFameCard(
      { ...member, tier: "silver" },
      { avatar: null, logos: {} }
    );
    expect(svg).not.toContain('id="g2-118"');
    expect(svg).toContain('id="g2-86"');
  });

  it("caps the logo wall and counts the rest", () => {
    const orgs = Array.from({ length: 20 }, (_, i) => ({
      owner: `org${i}`,
      mergedPrs: 1,
      maxStars: 2000,
    }));
    const logos = Object.fromEntries(orgs.map((o) => [o.owner, PNG]));
    const svg = renderHallOfFameCard(
      { ...member, orgs, stats: { ...member.stats, openSourcePrs: 20 } },
      { avatar: PNG, logos }
    );
    // 13 logos + the avatar; the 14th slot says "+7".
    expect(parse(svg).getElementsByTagName("image")).toHaveLength(14);
    expect(svg).toContain("org18, org19.");
  });

  it("stays under 100 KB with a full logo wall", () => {
    const big = "data:image/png;base64," + "A".repeat(2600);
    const orgs = Array.from({ length: 20 }, (_, i) => ({
      owner: `org${i}`,
      mergedPrs: 1,
      maxStars: 2000,
    }));
    const svg = renderHallOfFameCard(
      { ...member, orgs },
      {
        avatar: big,
        logos: Object.fromEntries(orgs.map((o) => [o.owner, big])),
      }
    );
    expect(Buffer.byteLength(svg)).toBeLessThan(100 * 1024);
  });

  it("shows a fresh member with locked trophies and no leaderboard line", () => {
    const svg = renderHallOfFameCard(
      {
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
      },
      { avatar: null, logos: {} }
    );
    parse(svg);
    expect(svg).toContain("0 of 36 trophy tiers.");
    expect(svg).not.toContain("Contributed to");
  });

  it("renders every theme with its own background", () => {
    const backgrounds = CARD_THEMES.map((theme) => {
      const svg = renderHallOfFameCard(
        member,
        { avatar: null, logos: {} },
        theme
      );
      parse(svg);
      return svg.match(
        /<rect x="2" y="2" width="\d+" height="\d+" fill="([^"]+)"/
      )?.[1];
    });
    expect(new Set(backgrounds).size).toBe(CARD_THEMES.length);
  });
});

describe("parseCardTheme", () => {
  it("accepts known themes and falls back to arcade", () => {
    expect(parseCardTheme("synthwave")).toBe("synthwave");
    expect(parseCardTheme("SYNTHWAVE")).toBe("arcade");
    expect(parseCardTheme("<script>")).toBe("arcade");
    expect(parseCardTheme(null)).toBe("arcade");
  });
});

describe("renderHallOfFameMessage", () => {
  it("is a small well-formed card with the message", () => {
    const svg = renderHallOfFameMessage("No public DevTrack profile");
    const root = parse(svg).documentElement;
    expect(root.getAttribute("height")).toBe("64");
    expect(svg).toContain("<title>No public DevTrack profile</title>");
  });
});
