import {
  ROUNDS,
  scoreDuel,
  type DuelFighter,
  type DuelStatKey,
} from "@/lib/duel";
import type { Mood } from "./faces";

/**
 * The landing page's story, as data: what happens at which beat. One beat is
 * one screen of scrolling, so the whole film is driven by the scrollbar and
 * plays backwards just as well. film.ts draws it.
 */

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far t is through the span a to b, 0..1. */
export const seg = (t: number, a: number, b: number) =>
  clamp((t - a) / (b - a));
export const inOut = (x: number) =>
  x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2;
export const outCubic = (x: number) => 1 - (1 - x) ** 3;
export const hill = (x: number) => Math.sin(Math.PI * x);

/** Seeded, so every visitor sees the same year. */
export function hash(a: number, b = 0) {
  let h = Math.imul(a + 374761, 668265263) ^ Math.imul(b + 1274126, 1597334677);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/* ── The streak: a road of days ── */

export const DAYS = 364;
/** The day that was skipped. */
export const MISSED = 10;

type Hop = [
  start: number,
  end: number,
  from: number,
  to: number,
  height: number,
];
export const HOPS: Hop[] = [];
/** When each day of the walk is landed on, and lights up. */
export const LANDED = new Map<number, number>([[0, 0]]);
{
  const pace = [1.5, 1.3, 1.2, 1.1, 1, 0.95, 0.9, 0.85, 0.8];
  const total = pace.reduce((a, b) => a + b);
  let at = 2.15;
  pace.forEach((p, i) => {
    const length = (p / total) * 1.1;
    HOPS.push([at, at + length, i, i + 1, 0.8]);
    at += length;
  });
  // Over the gap, then faster than before.
  HOPS.push([3.84, 4.08, 9, 11, 1.25]);
  at = 4.08;
  for (let i = 11; i < 18; i++) {
    HOPS.push([at, at + 0.068, i, i + 1, 0.6]);
    at += 0.068;
  }
  for (const [start, end, , to] of HOPS)
    LANDED.set(to, end - (end - start) * 0.18);
}
/** The last day of the walk; after it the rest of the year rushes by. */
export const WALKED = 18;

/** One hop, 0..1: crouch, fly, land. Gives how far, how high and the squash. */
export function hop(f: number): [along: number, up: number, squash: number] {
  if (f <= 0) return [0, 0, 1];
  if (f < 0.22) return [0, 0, 1 - 0.18 * Math.sin(((f / 0.22) * Math.PI) / 2)];
  if (f < 0.82) {
    const k = (f - 0.22) / 0.6;
    return [k, 4 * k * (1 - k), 1 + 0.1 * hill(k)];
  }
  if (f < 1)
    return [1, 0, 1 - 0.18 * Math.cos((((f - 0.82) / 0.18) * Math.PI) / 2)];
  return [1, 0, 1];
}

/** Where the walker is; `glide` is the same without the hopping, for the camera. */
export function walker(t: number) {
  let x = 0;
  let glide = 0;
  let y = 0;
  let squash = 1;
  for (const [start, end, from, to, height] of HOPS) {
    if (t >= end) {
      x = glide = to;
      continue;
    }
    if (t > start) {
      const f = (t - start) / (end - start);
      const [along, up, s] = hop(f);
      x = lerp(from, to, along);
      glide = lerp(from, to, f);
      y = up * height;
      squash = s;
    }
    break;
  }
  return { x, glide, y, squash };
}

/** The streak's length at t, for the big number. */
export function streakAt(t: number) {
  if (t > 3.42 && t < (LANDED.get(MISSED + 1) ?? 0)) return 0;
  let days = 1;
  for (const [, , , to] of HOPS)
    if (t >= (LANDED.get(to) ?? 0)) days = to < MISSED ? to + 1 : to - MISSED;
  return days;
}

/** The year folded into a 20 x 20 square; the two gaps it leaves are the eyes. */
export const FOLD_SIZE = 20;
export const FOLD: Array<[column: number, row: number]> = [];
for (let row = 0; row < FOLD_SIZE; row++)
  for (let col = 0; col < FOLD_SIZE; col++) {
    const eye =
      row > 7 && row < 14 && ((col > 4 && col < 8) || (col > 11 && col < 15));
    if (!eye) FOLD.push([col, row]);
  }

/* ── The duel: DevTrack's own eight rounds, scored by its own rules ── */

const fighter = (
  login: string,
  stats: Record<DuelStatKey, number>
): DuelFighter => ({
  login,
  name: null,
  member: false,
  tier: null,
  level: 1,
  rank: null,
  rankEstimated: false,
  topLanguage: null,
  stats,
});

/** Made-up players: you lead, fall behind, come back and hold on. */
const SAMPLE = scoreDuel(
  fighter("you", {
    score: 812,
    streak: 19,
    longestStreak: 61,
    activeDays: 288,
    contributions: 2914,
    commits: 9460,
    prs: 318,
    reviews: 205,
  }),
  fighter("your-friend", {
    score: 774,
    streak: 42,
    longestStreak: 90,
    activeDays: 251,
    contributions: 2208,
    commits: 7031,
    prs: 402,
    reviews: 167,
  })
);

/** How [you, your friend] take each round, once it's decided. */
const FEELINGS: Record<DuelStatKey, [Mood, Mood]> = {
  score: ["proud", "half"],
  streak: ["worry", "smug"],
  longestStreak: ["sad", "joy"],
  activeDays: ["firm", "big"],
  contributions: ["smug", "firm"],
  commits: ["joy", "worry"],
  prs: ["big", "proud"],
  reviews: ["joy", "gasp"],
};

export const BOUTS = SAMPLE.rounds.map((round) => ({
  key: round.key,
  // "Best streak (1y)" is for the real thing; here the short name reads best.
  name: round.label.replace(/ \(.*\)$/, ""),
  values: [round.left ?? 0, round.right ?? 0] as [number, number],
  unit: round.unit ?? "",
  /** 0 when you win it, 1 when your friend does. */
  winner: round.winner === "left" ? 0 : 1,
  feelings: FEELINGS[round.key],
}));
export const FINAL_SCORE: [number, number] = [
  SAMPLE.wins.left,
  SAMPLE.wins.right,
];

export const DUEL_START = 8.5;
const ROUND = 0.62;
/** The last round takes its time. */
const LAST_ROUND = 1.06;
const LAST = ROUNDS.length - 1;
export const DUEL_END = DUEL_START + LAST * ROUND + LAST_ROUND;

/** Your lead before round i, and after the last one. */
const LEAD = [0];
for (const bout of BOUTS)
  LEAD.push(LEAD[LEAD.length - 1] + (bout.winner === 0 ? 1 : -1));

export function boutAt(t: number) {
  const i = clamp(Math.floor((t - DUEL_START) / ROUND + 1e-6), 0, LAST);
  const last = i === LAST;
  const r = clamp((t - DUEL_START - i * ROUND) / (last ? LAST_ROUND : ROUND));
  // Counting up, then the push, then it's settled.
  const [counted, push, settled] = last
    ? [0.4, 0.66, 0.82]
    : [0.44, 0.52, 0.72];
  return {
    i,
    last,
    r,
    count: seg(r, 0.1, counted),
    strain: seg(r, 0.16, push),
    give: inOut(seg(r, push, settled)),
    pushed: r >= push,
    settled: r >= settled,
  };
}

/** Your share of the screen, 0..1: the line between the two of you. */
export function shareAt(t: number) {
  if (t < DUEL_START) return 0.5;
  const { i, strain, give } = boutAt(t);
  const direction = BOUTS[i].winner === 0 ? 1 : -1;
  // It bows the wrong way first, so nobody can tell who's about to win.
  const bow = Math.sin(((strain < 1 ? strain : 1 - give) * Math.PI) / 2);
  return (
    0.5 + lerp(LEAD[i], LEAD[i + 1], give) * 0.078 - direction * 0.022 * bow
  );
}

/* ── Acting: what each of them feels and where they look, by beat ── */

export type Pose = [mood: Mood, lookX: number, lookY: number];
type Cue = [at: number, mood: Mood, lookX?: number, lookY?: number];

const YOU: Cue[] = [
  [0, "open"],
  [0.35, "big"],
  [0.7, "open"],
  [1.4, "open", -1],
  [1.62, "open", 1],
  [1.84, "half", 0, 0.6],
  [2, "open", 1],
  [2.75, "happy"],
  [3.27, "half"],
  [3.4, "shut"],
  [3.68, "big"],
  [3.74, "sad", 1, 1],
  [3.82, "firm", 1],
  [4.3, "happy", 0.6],
  [6.2, "open"],
  [6.3, "happy"],
  [6.46, "big", 1],
  [6.75, "open", 1],
  [7.16, "half", 1],
  [7.32, "firm", 1],
  [7.62, "squint"],
  [8, "firm", 1],
];
const FRIEND: Cue[] = [
  [0, "open", -1],
  [7.02, "happy", -1],
  [7.1, "open", -1, 1],
  [7.18, "open", -1, -0.8],
  [7.26, "smug", -1],
  [7.62, "squint"],
  [8, "firm", -1],
];
const YOU_AFTER: Cue[] = [
  [0, "joy"],
  [14.95, "open", 1],
  [15.1, "half", 1, 0.4],
  [15.3, "happy", 1],
  [15.55, "proud"],
];
const FRIEND_AFTER: Cue[] = [
  [0, "gasp", -1],
  [14.12, "worry", 0, 1],
  [14.5, "sad", 1, 0.8],
  [15.29, "big", -1],
  [15.42, "half", -1],
  [15.55, "happy"],
];

function cueAt(cues: Cue[], t: number): Pose {
  let current = cues[0];
  for (const cue of cues) {
    if (cue[0] > t) break;
    current = cue;
  }
  return [current[1], current[2] ?? 0, current[3] ?? 0];
}

/** Both poses. On tall screens the friend is above you instead of beside you. */
export function posesAt(t: number, tall: boolean): [Pose, Pose] {
  if (t < DUEL_START) return [cueAt(YOU, t), cueAt(FRIEND, t)];
  if (t >= DUEL_END) return [cueAt(YOU_AFTER, t), cueAt(FRIEND_AFTER, t)];
  const { i, r, strain, pushed, settled } = boutAt(t);
  const pose = (who: 0 | 1): Pose => {
    // Towards each other.
    const side = who === 0 ? 1 : -1;
    const [x, y] = tall ? [0, -side] : [side, 0];
    if (r < 0.1)
      return [i ? BOUTS[i - 1].feelings[who] : "firm", x * 0.5, y * 0.5];
    if (!pushed) return [strain < 0.55 ? "firm" : "grit", x, y];
    if (!settled) return [BOUTS[i].winner === who ? "grit" : "gasp", x, y];
    const mood = BOUTS[i].feelings[who];
    if (mood === "sad" || mood === "worry") return [mood, x * -0.4, 1];
    if (mood === "proud" || mood === "joy") return [mood, 0, 0];
    return [mood, x, y];
  };
  return [pose(0), pose(1)];
}

/* ── Words ── */

const [WON, LOST] = FINAL_SCORE;
/** Subtitles, written out by the scroll. */
export const SUBTITLES: Array<[from: number, to: number, line: string]> = [
  [1.3, 2.02, "Day one. Just you."],
  [2.14, 3.24, "Ship something every day and the road lights up."],
  [3.36, 3.78, "Miss one and the streak is gone."],
  [3.86, 4.58, "So you get up and start again."],
  [4.9, 6.3, "A year of days adds up to you."],
  [6.5, 7.18, "Then a friend says they ship more."],
  [7.28, 7.96, "There is one way to settle it."],
  [14.56, 15.2, `You win, ${WON} to ${LOST}. They say they\u2019re fine.`],
  [15.62, 16.5, "Send them the card. They\u2019ll want a rematch."],
];

/** The page's sections sit between these two parts of the film. */
export const STORY_END = 16.2;
export const FINALE_START = 16.5;
export const FINALE_END = 18.6;

/** For the header. The last one is the finale, at the bottom of the page. */
export const CHAPTERS: Array<{ name: string; at: number; color: string }> = [
  { name: "One commit", at: 0, color: "#2fdc6c" },
  { name: "The streak", at: 2.1, color: "#ffbe2e" },
  { name: "You", at: 6.02, color: "#2fe0cd" },
  { name: "The duel", at: 7.05, color: "#ff7a2b" },
  { name: "The rematch", at: 15.98, color: "#ff4f6d" },
  { name: "Everyone", at: FINALE_END, color: "#b061ff" },
];

/** With reduced motion the film is a set of stills: these. */
export const STILLS = [
  0,
  1.95,
  3.1,
  3.5,
  4.5,
  5.72,
  6.21,
  7.05,
  7.55,
  ...BOUTS.map((_, i) => DUEL_START + i * ROUND + (i === LAST ? 0.95 : 0.52)),
  15,
  16.05,
  18.3,
  FINALE_END,
];
