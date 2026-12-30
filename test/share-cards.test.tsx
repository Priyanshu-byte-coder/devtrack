import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GUIDES } from "@/content/guides";
import { DuelCard } from "@/lib/gamification/duel-card";
import {
  ShareCard,
  artFor,
  fitSize,
  textEms,
  type ShareCardData,
} from "@/lib/gamification/share-card";
import { SiteCard, WrappedCard, titleLines } from "@/lib/og/site-card";
import { TIERS } from "@/lib/gamification/scoring";
import type { DuelFighter, DuelResult } from "@/lib/duel";

const PUBLIC = join(__dirname, "..", "public");
const ranked: Extract<ShareCardData, { state: "ranked" }> = {
  state: "ranked",
  login: "octocat",
  rank: 14,
  total: 1204,
  tier: "gold",
  scoreV2: 688,
  level: 21,
  movement: { kind: "up", places: 2 },
  streak: 128,
  commits: 4821,
  prs: 312,
};
/** The words on a card, in order. */
const words = (card: React.ReactElement) =>
  renderToStaticMarkup(card)
    .replace(/<svg.*?<\/svg>/g, "")
    .split(/<[^>]+>/)
    .filter(Boolean)
    .map((w) => w.replaceAll("&#x27;", "'"));

describe("share card", () => {
  it("shows the tier, rank, score and every stat, and what to do next", () => {
    expect(words(<ShareCard data={ranked} />)).toEqual([
      "@octocat",
      "GOLD",
      "#14",
      "+2",
      "OF 1,204",
      "688",
      "SCORE",
      "21",
      "LEVEL",
      "128",
      "STREAK",
      "4,821",
      "COMMITS",
      "312",
      "PRS",
      "WHAT'S YOUR SCORE?",
      "DEVTRACK.LIVE",
    ]);
  });

  it("leaves out what the member hides", () => {
    const text = words(
      <ShareCard data={{ ...ranked, streak: null, commits: null }} />
    );
    expect(text).not.toContain("STREAK");
    expect(text).not.toContain("COMMITS");
    expect(text).toContain("PRS");
  });

  it.each([
    [1200, 630],
    [1080, 1080],
    [1200, 400],
  ])("draws the same facts at %ix%i", (width, height) => {
    const card = <ShareCard data={ranked} width={width} height={height} />;
    expect(renderToStaticMarkup(card)).toContain(
      `width:${width}px;height:${height}px`
    );
    for (const word of ["@octocat", "GOLD", "#14", "688", "128", "312"])
      expect(words(card)).toContain(word);
  });

  it("splits a very long name instead of shrinking it to nothing", () => {
    const text = words(
      <ShareCard
        data={{ ...ranked, login: "a-very-long-username-with-39-characters" }}
      />
    );
    expect(text.slice(0, 2)).toEqual([
      "@a-very-long-username-",
      "with-39-characters",
    ]);
  });

  it("asks for a score when there is nobody to name", () => {
    expect(words(<ShareCard data={{ state: "guest" }} />)).toEqual([
      "WHAT'S",
      "THIS DEV'S",
      "SCORE?",
      "WHAT'S YOUR SCORE?",
      "DEVTRACK.LIVE",
    ]);
  });

  it("has a picture on disk for every card", () => {
    for (const art of [
      ...TIERS.map((tier) => artFor({ ...ranked, tier })),
      artFor({ state: "guest" }),
      artFor({ state: "unranked", login: "x" }),
      "bit",
      "year",
      "tower-cyan",
      "tower-orange",
    ])
      expect(existsSync(join(PUBLIC, "og/art", `${art}.png`)), art).toBe(true);
    for (const font of ["jersey-10", "chakra-petch-600"])
      // TrueType, which is all the card renderer reads.
      expect(
        readFileSync(join(PUBLIC, "fonts", `${font}.ttf`)).readUInt32BE(0)
      ).toBe(0x00010000);
  });

  it("measures text to fit it", () => {
    const size = fitSize("PLATINUM", 500, 999);
    expect(textEms("PLATINUM") * size).toBeLessThanOrEqual(500);
    expect(textEms("PLATINUM") * (size + 1)).toBeGreaterThan(500);
    expect(fitSize("A", 500, 90)).toBe(90);
  });
});

describe("the other cards", () => {
  const fighter = (login: string) =>
    ({ login, tier: "gold", level: 9 }) as DuelFighter;
  const duel = (winner: DuelResult["winner"], flawless = false) =>
    words(
      <DuelCard
        left={fighter("ada")}
        right={fighter("bob")}
        result={{ winner, flawless, wins: { left: 4, right: 2 } } as DuelResult}
      />
    );

  it("names the winner of a duel, or a draw", () => {
    expect(duel("left").slice(0, 2)).toEqual(["@ada", "WINS THE DUEL"]);
    expect(duel("right", true).slice(0, 2)).toEqual([
      "@bob",
      "FLAWLESS VICTORY",
    ]);
    expect(duel(null)[0]).toBe("IT'S A DRAW");
  });

  it("carries the site's promise and the year", () => {
    expect(
      words(<SiteCard />)
        .slice(0, 4)
        .join(" ")
    ).toBe("TURN YOUR GITHUB INTO A HIGH SCORE");
    expect(words(<WrappedCard year={2026} />)).toContain("2026");
  });

  it("breaks guide titles into at most five lines and loses no word", () => {
    for (const { title } of GUIDES) {
      const lines = titleLines(title);
      expect(lines.length).toBeLessThanOrEqual(5);
      expect(lines.join(" ")).toBe(title);
    }
  });
});
