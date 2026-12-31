import { describe, expect, it } from "vitest";
import {
  CARD_ACCENTS,
  CARD_SCENES,
  CARD_SIZES,
  CARD_STATS,
  defaultCardStats,
  formatCardSpec,
  isCardStatPublic,
  parseCardSpec,
  type CardAccent,
  type CardShape,
  type CardStat,
} from "@/lib/gamification/card-spec";

/** Every way to pick one to four of the eight numbers. */
const PICKS = Array.from({ length: 256 }, (_, bits) =>
  CARD_STATS.filter((_, i) => bits & (1 << i))
).filter((stats) => stats.length >= 1 && stats.length <= 4);

describe("card spec", () => {
  it("reads back every card it can write, and there is a fixed number", () => {
    const names = new Set<string>();
    for (const size of Object.keys(CARD_SIZES) as CardShape[])
      for (const scene of CARD_SCENES)
        for (const accent of Object.keys(CARD_ACCENTS) as CardAccent[])
          for (const stats of PICKS) {
            const spec = { size, scene, accent, stats };
            const name = formatCardSpec(spec);
            expect(parseCardSpec(name)).toEqual(spec);
            names.add(name);
          }
    expect(names.size).toBe(4 * 4 * 5 * 162);
  });

  it("writes the numbers in one order, however they were picked", () => {
    const spec = { size: "wide", scene: "rocket", accent: "pink" } as const;
    expect(formatCardSpec({ ...spec, stats: ["prs", "score", "streak"] })).toBe(
      "wide-rocket-pink-score.streak.prs"
    );
  });

  it.each([
    ["another order", "wide-rocket-pink-streak.score"],
    ["a repeat", "wide-rocket-pink-score.score"],
    ["five numbers", "wide-rocket-pink-score.streak.commits.prs.reviews"],
    ["no numbers", "wide-rocket-pink-"],
    ["a missing part", "wide-rocket-score"],
    ["an extra part", "wide-rocket-pink-score-1"],
    ["capitals", "Wide-rocket-pink-score"],
    ["a file ending", "wide-rocket-pink-score.png"],
    ["an unknown number", "wide-rocket-pink-score.email"],
    ["an inherited key", "constructor-rocket-pink-score"],
    ["an inherited colour", "wide-rocket-toString-score"],
    ["spaces", " wide-rocket-pink-score"],
    ["something huge", `wide-rocket-pink-${"score.".repeat(9999)}`],
    ["nothing", ""],
    ["no text", undefined],
    ["a list", ["wide-rocket-pink-score"]],
  ])("refuses %s", (_name, text) => {
    expect(parseCardSpec(text)).toBeNull();
  });

  it("knows which numbers each setting hides", () => {
    const hidden = (widgets: string[]) =>
      CARD_STATS.filter((stat) => !isCardStatPublic(stat, widgets));
    expect(hidden(["streak", "contributions", "opensource"])).toEqual([]);
    expect(hidden(["streak", "opensource"])).toEqual(["commits", "level"]);
    expect(hidden([])).toEqual(["streak", "commits", "level", "opensource"]);
  });

  it("starts with the numbers the standard card shows, then the next best", () => {
    const start = (missing: CardStat[]) =>
      defaultCardStats((stat) => !missing.includes(stat));
    expect(start([])).toEqual(["score", "streak", "commits", "prs"]);
    expect(start(["streak"])).toEqual(["score", "commits", "prs", "level"]);
    expect(start(["streak", "commits", "level", "opensource"])).toEqual([
      "score",
      "prs",
      "reviews",
      "badges",
    ]);
  });
});
