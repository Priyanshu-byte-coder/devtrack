import type { AchievementTrackId } from "./achievements";
import type { Tier } from "./scoring";
import { TIER_STYLE } from "./tier-palette";
import { spritePaths, TIER_SHADE } from "./trophy-sprite";

/**
 * The big badge cup, for the profile shelf and the dashboard strip: the
 * trophy sprite with room on the bowl for a picture of what it was won for.
 * Letters are the trophy sprite's colour roles, plus E for that picture.
 */
const CUP = [
  "......C....CC....C......",
  "......CC..CCCC..CC......",
  "......CCCCCCCCCCCC......",
  "...OOOOOOOOOOOOOOOOOO...",
  "...OHHHHHHHHHHHHHHFSO...",
  "OOOOOOOOOOOOOOOOOOOOOOOO",
  "OHFOHFFFFFFFFFFFFFFSOFSO",
  "OFOOHFFFFFFFFFFFFFFSOOSO",
  "OFOOHFFFFFFFFFFFFFFSOOSO",
  "OFOOHFFFFFFFFFFFFFFSOOSO",
  "OFOOHFFFFFFFFFFFFFFSOOSO",
  "OFFOHFFFFFFFFFFFFFFSOFSO",
  "OOFFOFFFFFFFFFFFFFFSFSOO",
  ".OOFOHFFFFFFFFFFFFSOSOO.",
  "..OOOHFFFFFFFFFFFFSOOO..",
  "....OOHFFFFFFFFFFSOO....",
  ".....OOHFFFFFFFFSOO.....",
  "......OOOHFFFFSOOO......",
  "........OOHFFSOO........",
  ".........OHFFSO.........",
  "........OOHFFSOO........",
  "......OOHHFFFFSSOO......",
  "....OOOOOOOOOOOOOOOO....",
  "....OBBBBBBBBBBBBBBO....",
  "....OBPPPPPGGPPPPPBO....",
  "....OBBBBBBBBBBBBBBO....",
  "....OOOOOOOOOOOOOOOO....",
];

export const BADGE_W = 24;
export const BADGE_H = CUP.length;

/** Where the 10x9 picture sits on the cup. */
const EMBLEM_X = 7;
const EMBLEM_Y = 6;

const EMBLEMS: Record<AchievementTrackId, readonly string[]> = {
  // A log: commits down a branch, each with its message. A single commit's
  // ring reads as a zero.
  commits: [
    "###.......",
    "###.######",
    ".#........",
    "###.......",
    "###.####..",
    ".#........",
    "###.......",
    "###.#####.",
    "..........",
  ],
  // GitHub's pull request sign.
  prs: [
    "###..#....",
    "#.#.##....",
    "###.#####.",
    ".#...##.#.",
    ".#....#.#.",
    ".#......#.",
    "###....###",
    "#.#....#.#",
    "###....###",
  ],
  // A speech bubble with a tick.
  reviews: [
    ".########.",
    "########.#",
    "#######..#",
    "#.####..##",
    "#..##..###",
    "##....####",
    "###..#####",
    ".########.",
    "..##......",
  ],
  // A flame.
  streak: [
    "....##....",
    "....###...",
    "..#.####..",
    ".########.",
    ".########.",
    "####..####",
    "###....###",
    ".##....##.",
    "..######..",
  ],
  // A heart: work given away.
  opensource: [
    ".###..###.",
    "##########",
    "##########",
    "##########",
    ".########.",
    "..######..",
    "...####...",
    "....##....",
    "..........",
  ],
  // Number one.
  rank: [
    "....##....",
    "...###....",
    "..####....",
    "....##....",
    "....##....",
    "....##....",
    "....##....",
    "..######..",
    "..######..",
  ],
  // A calendar with every day filled in.
  activeDays: [
    ".##....##.",
    "##########",
    "##########",
    "#........#",
    "#.##.##.##",
    "#........#",
    "#.##.##.##",
    "#........#",
    "##########",
  ],
  // A flag on new land.
  repos: [
    ".##.......",
    ".######...",
    ".########.",
    ".########.",
    ".######...",
    ".##.......",
    ".##.......",
    ".##.......",
    "#######...",
  ],
  // Two people.
  owners: [
    "..........",
    ".##....##.",
    "####..####",
    "####..####",
    ".##....##.",
    "..........",
    ".###..###.",
    "####..####",
    "####..####",
  ],
  // A star.
  stars: [
    "....##....",
    "....##....",
    "...####...",
    "##########",
    ".########.",
    "..######..",
    "..######..",
    ".###..###.",
    ".#......#.",
  ],
  // Level up.
  level: [
    "....##....",
    "...####...",
    "..######..",
    ".###..###.",
    "....##....",
    "...####...",
    "..######..",
    ".########.",
    "###....###",
  ],
};

const LOCKED = {
  O: "#4a5474",
  F: "#1d2336",
  H: "#2b334c",
  S: "#141929",
  B: "#141929",
  P: "#343d5a",
  G: null,
  C: null,
  E: "#8f9bbd",
};

function colours(tier: Tier | null) {
  if (!tier) return LOCKED;
  const { accent, gem } = TIER_STYLE[tier];
  return {
    // Black would vanish on the black page.
    O: "#2f374f",
    F: accent,
    H: gem,
    S: TIER_SHADE[tier],
    B: "#10141f",
    P: accent,
    G: tier === "diamond" || tier === "legend" ? "#ffffff" : null,
    C: tier === "legend" ? "#ffd86b" : null,
    E: "#05070f",
  };
}

const cups = new Map<string, { fill: string; d: string }[]>();

/** Path data per colour for one badge; `tier` null draws it locked. */
export function badgePaths(track: AchievementTrackId, tier: Tier | null) {
  const key = `${track}-${tier}`;
  let paths = cups.get(key);
  if (!paths) {
    const rows = CUP.map((row, y) =>
      [...row]
        .map((ch, x) =>
          EMBLEMS[track][y - EMBLEM_Y]?.[x - EMBLEM_X] === "#" ? "E" : ch
        )
        .join("")
    );
    paths = spritePaths(rows, colours(tier));
    cups.set(key, paths);
  }
  return paths;
}
