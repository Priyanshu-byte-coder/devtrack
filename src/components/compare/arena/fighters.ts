import { TIERS, TIER_THRESHOLDS } from "@/lib/gamification/scoring";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";

/** A developer with a pillar. */
export interface Fighter {
  name: string;
  avatar: string;
  score: number;
  /** Index into TIERS, lowest first. */
  tier: number;
  commits: number;
  prs: number;
  reviews: number;
  streak: number;
  level: number;
  xp: number;
}

/**
 * A fighter as sent to the browser. There are hundreds, so without key names
 * and without the start that every GitHub avatar's address shares.
 */
export type Row = [
  name: string,
  avatar: string,
  score: number,
  tier: number,
  commits: number,
  prs: number,
  reviews: number,
  streak: number,
  level: number,
  xp: number,
];

const AVATARS = "https://avatars.githubusercontent.com/";

export const toRow = (f: Fighter): Row => [
  f.name,
  f.avatar.startsWith(AVATARS) ? f.avatar.slice(AVATARS.length) : f.avatar,
  f.score,
  f.tier,
  f.commits,
  f.prs,
  f.reviews,
  f.streak,
  f.level,
  f.xp,
];

export const fromRow = (row: Row): Fighter => {
  const [name, avatar, score, tier, commits, prs, reviews, streak, level, xp] =
    row;
  return {
    name,
    avatar: /^(https?|data):/.test(avatar) ? avatar : AVATARS + avatar,
    score,
    tier,
    commits,
    prs,
    reviews,
    streak,
    level,
    xp,
  };
};

/** The same picture at another size, where the address allows it. */
export function face(avatar: string, size: number) {
  if (!avatar.startsWith(AVATARS)) return avatar;
  const url = new URL(avatar);
  url.searchParams.set("s", String(size));
  return url.href;
}

/** The tiers, lowest first, with the colour of their light. */
export const BANDS = TIERS.map((tier, i) => ({
  name: TIER_STYLE[tier].label,
  key: tier,
  from: TIER_THRESHOLDS[tier],
  color: ["#ff8b42", "#c3cfe6", "#ffcf2e", "#22cfba", "#4b7dff", "#9a3df0"][i],
}));

export const nth = (n: number) => {
  const ten = n % 100;
  const end =
    ten > 10 && ten < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${end}`;
};

/** A name as typed, without the @ some people put in front. */
const bare = (text: string) => text.trim().replace(/^@+/, "").toLowerCase();

/** The fighter with exactly this name, or -1. */
export const indexOf = (fighters: Fighter[], text: string) => {
  const name = bare(text);
  return name ? fighters.findIndex((f) => f.name.toLowerCase() === name) : -1;
};

/** Up to five fighters: the exact name, then names that start with the text. */
export function matches(fighters: Fighter[], text: string): number[] {
  const query = bare(text);
  if (!query) return [];
  const found: [number[], number[], number[]] = [[], [], []];
  fighters.forEach((f, i) => {
    const at = f.name.toLowerCase().indexOf(query);
    if (at === 0) found[f.name.length === query.length ? 0 : 1].push(i);
    else if (at > 0) found[2].push(i);
  });
  return found.flat().slice(0, 5);
}
