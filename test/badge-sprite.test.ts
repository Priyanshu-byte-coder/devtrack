import { describe, expect, it } from "vitest";
import { ACHIEVEMENT_TRACKS } from "@/lib/gamification/achievements";
import { badgePaths } from "@/lib/gamification/badge-sprite";
import { TIERS } from "@/lib/gamification/scoring";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import { spritePaths } from "@/lib/gamification/trophy-sprite";

const drawing = (id: (typeof ACHIEVEMENT_TRACKS)[number]["id"]) =>
  JSON.stringify(badgePaths(id, "gold"));

describe("badge cups", () => {
  it("give every track its own picture", () => {
    const drawings = ACHIEVEMENT_TRACKS.map((t) => drawing(t.id));
    expect(new Set(drawings).size).toBe(ACHIEVEMENT_TRACKS.length);
  });

  it.each(TIERS)("are the solid colour of %s", (tier) => {
    const fills = badgePaths("commits", tier).map((p) => p.fill);
    expect(fills).toContain(TIER_STYLE[tier].accent);
  });

  it("show no tier colour while locked", () => {
    const fills = badgePaths("commits", null).map((p) => p.fill);
    for (const tier of TIERS) {
      expect(fills).not.toContain(TIER_STYLE[tier].accent);
    }
  });
});

describe("spritePaths", () => {
  it("joins neighbours of one colour and skips empty pixels", () => {
    expect(spritePaths(["FF.F"], { F: "#fff" }, 10, 20, 2)).toEqual([
      { fill: "#fff", d: "M10 20h4v2h-4zM16 20h2v2h-2z" },
    ]);
  });
});
