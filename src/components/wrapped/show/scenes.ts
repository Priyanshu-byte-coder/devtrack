import * as THREE from "three";
import {
  clamp01,
  easeOut,
  hash,
  type GlassBlock,
} from "@/components/nd/stage/glass";
import { languageColor } from "@/lib/language-colors";
import type { WrappedStats } from "@/lib/wrapped";
import { personaGlyph, yearGlyph } from "./glyphs";
import { vivid } from "./vivid";

/** One block for each day of the year. */
export const DAYS = 365;

export type SceneId =
  | "intro"
  | "hello"
  | "commits"
  | "days"
  | "streak"
  | "month"
  | "weekday"
  | "languages"
  | "prs"
  | "repo"
  | "clock"
  | "persona"
  | "final";

export type BitPose = "stand" | "wave" | "cheer" | "hop" | "surf";

export interface BitPlace {
  x: number;
  y: number;
  z: number;
  /** How tall he is, in blocks. */
  tall: number;
  turn: number;
  pose: BitPose;
  /** 0 to 1 through a hop. */
  hop?: number;
}

export interface Shot {
  from: [x: number, y: number, z: number];
  to: [x: number, y: number, z: number];
}

/** A name pinned to a point in the scene. */
export interface Sign {
  text: string;
  at: [x: number, y: number, z: number];
  strong?: boolean;
}

/** What the 365 blocks build while one story is on screen. */
export interface Scene {
  color: string;
  /** Where block i is `age` seconds into the story. */
  place(i: number, t: number, age: number, out: GlassBlock): void;
  /** `wide`: the copy is beside the scene instead of above it. */
  shot(age: number, wide: boolean): Shot;
  bit?(t: number, age: number): BitPlace;
  signs?(age: number): Sign[];
  /** How fast light fades down the blocks: low for walls. */
  fade?: number;
  /** Strength of the lamp in front; less where blocks have their own colours. */
  lamp?: number;
  confetti?: boolean;
}

/** The names the scenes print, already in the visitor's language. */
export interface Words {
  month: (index: number) => string;
  weekday: (index: number) => string;
  hour: (hour: number) => string;
  number: (value: number) => string;
}

interface Day {
  week: number;
  weekday: number;
  month: number;
  /** 0 to 4; -1 for days that haven't come yet. */
  level: number;
}

const LEVEL_HEIGHT = [0.5, 1.3, 2.3, 3.7, 5.4];

function daysOf(stats: WrappedStats): Day[] {
  const start = Date.UTC(stats.year, 0, 1);
  const offset = new Date(start).getUTCDay();
  const levels = stats.dailyLevels ?? "";
  return Array.from({ length: DAYS }, (_, i) => ({
    week: Math.floor((i + offset) / 7),
    weekday: (i + offset) % 7,
    month: new Date(start + i * 86_400_000).getUTCMonth(),
    level: i < levels.length ? Number(levels[i]) : -1,
  }));
}

const orbit = (
  radius: number,
  height: number,
  angle: number,
  to: Shot["to"]
): Shot => ({
  from: [
    to[0] + Math.sin(angle) * radius,
    height,
    to[2] + Math.cos(angle) * radius,
  ],
  to,
});

/** The year lying on the floor: weeks along z towards the visitor. */
const WEEK = 1.12;
const alongYear = (week: number) => (26 - week) * WEEK;
const acrossYear = (weekday: number) => (weekday - 3) * WEEK;

export function createScenes(
  stats: WrappedStats,
  words: Words
): Record<SceneId, Scene> {
  const days = daysOf(stats);
  const monthly = stats.monthlyContributions ?? [];
  const weekly = stats.weekdayContributions ?? [];
  const bestMonth = monthly.length ? monthly.indexOf(Math.max(...monthly)) : -1;
  const bestDay = weekly.some((n) => n > 0)
    ? weekly.indexOf(Math.max(...weekly))
    : -1;
  const monthMiddle = (month: number) => {
    const weeks = days.filter((d) => d.month === month).map((d) => d.week);
    return alongYear((weeks[0] + weeks[weeks.length - 1]) / 2);
  };
  const monthSigns = (y: number, strong = -1): Sign[] =>
    Array.from({ length: 12 }, (_, month) => ({
      text: words.month(month),
      at: [-4.9, month === strong ? y : 0.4, monthMiddle(month)],
      strong: month === strong,
    }));

  /* The year in big figures. */
  const year = yearGlyph(stats.year);
  const figures: Omit<Scene, "shot"> = {
    color: "#ffbe2e",
    fade: 0.5,
    place(i, t, _age, out) {
      const cell = year[i];
      if (!cell) {
        // Days left over lie around at its feet.
        out.x = (hash(i) - 0.5) * 34;
        out.z = 3 + hash(i + 7) * 12;
        out.y = 0.6;
        out.h = 0.6;
        out.glow =
          hash(i * 3 + Math.floor(t * 0.4 + hash(i) * 9)) > 0.8 ? 0.7 : 0;
        return;
      }
      out.x = cell.x;
      out.y = cell.y + 1;
      out.z = cell.z;
      const sweep = Math.exp(
        -(((cell.x + cell.y - ((t * 9) % 60) + 18) / 2.4) ** 2)
      );
      const lit = hash(i * 1.7 + Math.floor(t * 0.5 + hash(i) * 20)) > 0.42;
      out.glow = (lit ? 0.62 : 0.1) + sweep * 0.7;
      out.color.set(cell.y > 10 ? "#ffbe2e" : "#ff7a2b");
    },
  };

  const calendar =
    (
      glow: (day: Day, i: number, t: number, age: number) => number,
      lift?: (day: Day, age: number) => number
    ): Scene["place"] =>
    (i, t, age, out) => {
      const day = days[i];
      out.x = acrossYear(day.weekday);
      out.z = alongYear(day.week);
      const tall = LEVEL_HEIGHT[Math.max(0, day.level)];
      out.y = (day.level < 0 ? 0.2 : tall) + (lift?.(day, age) ?? 0);
      out.h = out.y;
      out.glow = glow(day, i, t, age);
    };
  const LEVEL_GLOW = [0.02, 0.3, 0.52, 0.76, 1];
  const levelGlow = (day: Day) => LEVEL_GLOW[Math.max(0, day.level)];

  /* The longest streak as a staircase Bit runs up, a few steps standing for all. */
  const hops = Math.min(16, Math.max(1, stats.longestStreak));
  const FIRST_STEP = 4;
  const HOP = Math.min(0.32, 4.2 / hops);
  const RISE = 1.05;
  const stairs = (age: number) => {
    const climbed = Math.min(hops, Math.max(0, (age - 0.9) / HOP));
    return { step: Math.floor(climbed), part: clamp01((climbed % 1) / 0.75) };
  };
  const stepTop = (step: number) =>
    Math.min(step, FIRST_STEP + hops) * RISE + 1;

  /* Languages, in order, share the cube's blocks. */
  let used = 0;
  const shares = stats.topLanguages.map((language) => {
    used += (language.percentage / 100) * DAYS;
    return {
      until: used,
      color: new THREE.Color(vivid(languageColor(language.name))),
    };
  });

  const hours = stats.hourCounts ?? [];
  const busiest = Math.max(1, ...hours);
  const peak = stats.peakCodingHour.hour;
  const sunny = peak !== null && peak >= 5 && peak < 18;
  const orb = orbCells();
  const badge = personaGlyph(stats.personality?.id);
  const fort = castleCells();

  return {
    intro: {
      ...figures,
      shot: (age) =>
        orbit(42, 13, -0.46 + Math.sin(age * 0.16) * 0.12, [0, 10.6, 0]),
      bit: () => ({
        x: 5.5,
        y: 0,
        z: 7,
        tall: 6.5,
        turn: -0.25,
        pose: "stand",
      }),
    },

    hello: {
      ...figures,
      shot: (age, wide) =>
        orbit(28, 9, -0.1 - age * 0.03, [wide ? -1 : 1.5, 7.4, 6]),
      bit: () => ({ x: 1.5, y: 0, z: 8, tall: 11, turn: -0.1, pose: "wave" }),
    },

    commits: {
      color: "#ffbe2e",
      place(i, t, age, out) {
        const HEAP = 225;
        const angle = i * 2.39996;
        if (i < HEAP) {
          const r = Math.sqrt(i / HEAP) * 12.4;
          out.x = Math.round(Math.cos(angle) * r);
          out.z = Math.round(Math.sin(angle) * r);
          const slope = Math.max(0.4, 9.5 * (1 - r / 13) ** 1.15);
          out.y = slope * (0.35 + 0.65 * easeOut(age / 3.4)) + hash(i) * 0.9;
          out.h = out.y;
          const ring = Math.exp(-(((r - ((t * 7) % 15)) / 1.5) ** 2));
          out.glow =
            0.12 +
            (hash(i + Math.floor(t * 1.4 + hash(i) * 5)) > 0.62 ? 0.5 : 0) +
            ring * 0.6;
          return;
        }
        // The rest keep pouring in from above.
        const fall = (t * (0.55 + hash(i) * 0.2) + hash(i * 3)) % 1;
        const spread = 0.8 + hash(i + 2) * 2.6;
        out.x = Math.cos(angle) * spread;
        out.z = Math.sin(angle) * spread;
        out.y = 34 - fall * fall * 25;
        out.size = 0.95;
        out.glow = 1;
      },
      shot: (age) => orbit(34, 21, 0.5 + age * 0.05, [0, 8.4, 0]),
      bit: (t) => ({
        x: 9.2,
        y: 2.6 + Math.abs(Math.sin(t * 5)) * 0.8,
        z: 8,
        tall: 6.4,
        turn: 0.35,
        pose: "cheer",
      }),
    },

    days: {
      color: "#2fdc6c",
      place: calendar((day, i, t, age) => {
        // Lights up from January to December as the camera passes.
        const front = age * 15 - 6;
        const on = clamp01((front - day.week) / 1.5);
        const flash = Math.exp(-(((day.week - front) / 1.2) ** 2));
        const sparkle =
          hash(i + Math.floor(t * 0.9 + hash(i) * 7)) > 0.93 ? 0.25 : 0;
        return (
          levelGlow(day) * on +
          (day.level > 0 ? flash * 0.6 + sparkle : flash * 0.12)
        );
      }),
      shot: (age) => {
        const z = 20 - easeOut(age / 6) * 25;
        return { from: [-13.5, 15, z + 21], to: [0.6, 1.2, z - 1] };
      },
      signs: () => monthSigns(0.4),
    },

    streak: {
      color: "#ff7a2b",
      place(i, t, age, out) {
        const row = Math.floor(i / 13);
        const column = (i % 13) - 6;
        const { step } = stairs(age);
        out.x = column;
        out.z = 13 - row;
        out.y = stepTop(row) + hash(i) * 0.12;
        out.h = out.y;
        const reached = row <= FIRST_STEP + step;
        const middle = 1 - Math.min(1, Math.abs(column) / 8);
        const landing = Math.exp(-(((row - FIRST_STEP - step) / 0.9) ** 2));
        const flicker =
          hash(i + Math.floor(t * 2.5 + hash(i) * 4)) > 0.45 ? 1 : 0.45;
        out.glow = reached
          ? (0.3 + middle * 0.5) * flicker + landing * 0.6
          : 0.015;
        out.color
          .set("#ff7a2b")
          .lerp(FLAME, reached ? landing * 0.8 + middle * 0.25 : 0);
      },
      shot: (age) => {
        const { step, part } = stairs(age);
        const climbed = FIRST_STEP + step + part;
        const y = climbed * RISE;
        const z = 13 - climbed;
        return {
          from: [-15, y + 12.5, z + 22],
          to: [0, y + 5.4, z - 1],
        };
      },
      bit(_t, age) {
        const { step, part } = stairs(age);
        const from = FIRST_STEP + step;
        const done = step >= hops;
        return {
          x: 0,
          y:
            stepTop(from) +
            (stepTop(from + 1) - stepTop(from)) * (done ? 0 : part),
          z: 13 - from - (done ? 0 : part),
          tall: 6.6,
          turn: done ? -0.55 : Math.PI - 0.9,
          pose: done ? "cheer" : "hop",
          hop: done ? 0 : part,
        };
      },
      signs(age) {
        const { step, part } = stairs(age);
        const from = FIRST_STEP + step;
        return [
          {
            text: `×${words.number(Math.round((stats.longestStreak * step) / hops))}`,
            at: [0, stepTop(from) + 8.6, 13 - from - part],
            strong: true,
          },
        ];
      },
    },

    month: {
      color: "#4b86ff",
      place: calendar(
        (day, i, t) =>
          day.month === bestMonth
            ? 0.5 +
              levelGlow(day) * 0.55 +
              (hash(i + Math.floor(t * 1.2)) > 0.8 ? 0.2 : 0)
            : levelGlow(day) * 0.16,
        (day, age) =>
          day.month === bestMonth ? easeOut((age - 0.7) / 1.1) * 7 : 0
      ),
      shot: (age) => {
        const z = bestMonth < 0 ? 0 : monthMiddle(bestMonth);
        return { from: [-19 + age * 0.7, 21, z + 26], to: [-1, 8.6, z - 0.5] };
      },
      signs: () =>
        monthSigns(8.5, bestMonth).filter(
          (sign) =>
            bestMonth < 0 || Math.abs(sign.at[2] - monthMiddle(bestMonth)) < 11
        ),
      bit: () => ({
        x: 0,
        y: 7 + LEVEL_HEIGHT[4],
        z: bestMonth < 0 ? 0 : monthMiddle(bestMonth),
        tall: 5.4,
        turn: -0.5,
        pose: "cheer",
      }),
    },

    weekday: {
      color: "#b061ff",
      place: calendar(
        (day, i, t) => {
          if (day.weekday !== bestDay) return levelGlow(day) * 0.14;
          const wave = Math.exp(-(((day.week - ((t * 14) % 64)) / 2.4) ** 2));
          return (
            0.42 + levelGlow(day) * 0.4 + wave * 0.6 + (hash(i) - 0.5) * 0.1
          );
        },
        (day, age) =>
          day.weekday === bestDay
            ? easeOut((age - 0.5 - (day.week / 53) * 0.8) / 0.8) * 5.5
            : 0
      ),
      shot: (age) => ({ from: [-17, 15 + age * 0.3, 33], to: [1, 3, 9] }),
    },

    languages: {
      color: stats.topLanguages[0]
        ? vivid(languageColor(stats.topLanguages[0].name))
        : "#22d8ff",
      fade: 0.42,
      place(i, t, age, out) {
        const layer = Math.floor(i / 49);
        const x = (i % 7) - 3;
        const z = Math.floor((i % 49) / 7) - 3;
        // A slice turns now and then, like the puzzle.
        const turn = Math.floor(t / 1.5);
        const slice = Math.floor(hash(turn) * 8);
        const swing =
          slice === layer
            ? easeOut((t % 1.5) / 0.9) * (Math.PI / 2) * (turn % 2 ? 1 : -1)
            : 0;
        out.x = x * Math.cos(swing) + z * Math.sin(swing);
        out.z = z * Math.cos(swing) - x * Math.sin(swing);
        out.y = 2.4 + layer * 1.04 + Math.sin(t * 0.9) * 0.4;
        out.size = 0.98;
        const share = shares.find((entry) => i < entry.until);
        out.color.set("#39405c");
        if (share) out.color.copy(share.color);
        const lit = hash(i * 1.3 + Math.floor(t * 0.6 + hash(i) * 9));
        out.glow = share ? 0.1 + lit * 0.26 + (swing ? 0.1 : 0) : 0.1;
        out.glow *= easeOut(age - layer * 0.08);
      },
      shot: (age) => orbit(21, 14, 0.55 + age * 0.12, [0, 5.6, 0]),
      lamp: 0,
    },

    prs: {
      color: "#b061ff",
      place(i, t, _age, out) {
        const BRANCH = 124;
        const lanes = branchLanes(i < BRANCH);
        const branch = i < BRANCH;
        const n = branch ? i : i - BRANCH;
        const rows = branch
          ? BRANCH / lanes
          : Math.floor((DAYS - BRANCH) / lanes);
        const lane = (n % lanes) - (lanes - 1) / 2;
        const flow =
          (Math.floor(n / lanes) / rows + t * (branch ? 0.13 : 0.09)) % 1;
        // The main line runs straight at the visitor; the branch swoops in.
        const z = branch ? -27 + flow * 34 : -26 + flow * 48;
        const join = branch ? 1 - easeInOut(clamp01((z + 24) / 27)) : 0;
        out.x = lane - 17 * join;
        out.y = 2 + join * 9.5 + (branch ? 1 : 0);
        out.z = z;
        out.h = 1;
        const merged = clamp01((z - 0) / 8);
        out.color.set(branch ? "#22d8ff" : "#8a4dff").lerp(MERGED, merged);
        const pulse = Math.exp(-(((((z + 60 - t * 26) % 40) + 40) % 40) / 5));
        out.glow = 0.42 + pulse * 0.5 + merged * 0.3;
        if (branch) out.size = 1 - clamp01((flow - 0.94) / 0.06);
      },
      shot: (age) => ({ from: [-11 + age * 0.4, 15, 27], to: [-0.6, 4.6, 2] }),
      bit: (t) => ({
        x: Math.sin(t * 1.4) * 0.35,
        y: 2 + Math.sin(t * 7) * 0.08,
        z: 9,
        tall: 6.8,
        turn: 0.75,
        pose: "surf",
      }),
    },

    repo: {
      color: "#22d8ff",
      fade: 0.55,
      place(i, t, _age, out) {
        const cell = fort[i];
        if (!cell) {
          out.size = 0;
          return;
        }
        out.x = cell.x;
        out.z = cell.z;
        out.y = cell.h;
        out.h = cell.h;
        const lit = hash(i * 2.1 + Math.floor(t * 0.4 + hash(i) * 12));
        out.glow = cell.top ? 0.55 + lit * 0.45 : lit > 0.6 ? 0.5 : 0.05;
        if (cell.keep) out.color.set("#ffbe2e");
      },
      shot: (age, wide) =>
        orbit(39, 21, -0.52 + age * 0.04, [wide ? -3 : 0, 5, 0]),
      bit: () => ({
        x: 0,
        y: 0.1,
        z: 12.5,
        tall: 5.6,
        turn: -0.35,
        pose: "wave",
      }),
    },

    clock: {
      color: sunny ? "#ffbe2e" : "#7a9dff",
      fade: 0.5,
      place(i, t, age, out) {
        const BARS = 24 * 6;
        if (i < BARS) {
          const hour = Math.floor(i / 6);
          out.x = (hour - 11.5) * 1.08;
          out.z = 3 - (i % 6) * 1.08;
          const share = (hours[hour] ?? 0) / busiest;
          out.y = 0.7 + share * 6.4 + hash(i) * 0.25;
          out.h = out.y;
          const isPeak = hour === peak;
          out.glow = isPeak ? 1.05 : 0.1 + share * 0.38;
          out.color.set(isPeak ? "#ffbe2e" : "#5f7dff");
          return;
        }
        const cell = orb[i - BARS];
        if (!cell) {
          out.size = 0;
          return;
        }
        // The sun or moon comes up behind the busiest hour.
        const up = easeOut((age - 0.4) / 2.4);
        out.x = ((peak ?? 12) - 11.5) * 0.62 + cell.x * 1.02;
        out.y = -6 + up * 19 + cell.y * 1.02;
        out.z = -9 + cell.z * 1.02;
        const shade = hash(i * 1.9);
        out.color.set(sunny ? "#ffb21f" : "#e9e6ff");
        out.glow = sunny
          ? 0.62 + Math.sin(t * 2 + shade * 9) * 0.16
          : 0.36 + (cell.crater ? 0 : 0.26);
      },
      shot: (age, wide) =>
        orbit(45, 12, -0.2 + age * 0.03, [wide ? 2 : 4.5, 7, 0]),
      signs: () =>
        [0, 6, 12, 18].map((hour): Sign => ({
          text: words.hour(hour),
          at: [(hour - 11.5) * 1.08, -0.2, 5.2],
        })),
    },

    persona: {
      color: badge.color,
      fade: 0.4,
      confetti: true,
      place(i, t, age, out) {
        const cell = badge.cells[i];
        if (!cell) {
          // A round floor of light for the winner.
          const n = i - badge.cells.length;
          const angle = n * 2.39996;
          const r = 1.05 * Math.sqrt(n);
          out.x = Math.round(Math.cos(angle) * r);
          out.z = Math.round(Math.sin(angle) * r) + 7;
          out.y = 0.5;
          out.h = 0.5;
          out.glow =
            0.16 + Math.exp(-(((r - ((t * 6) % 14)) / 1.2) ** 2)) * 0.8;
          return;
        }
        out.x = cell.x;
        out.y = cell.y + 3.2 + Math.sin(t * 1.1) * 0.35;
        out.z = cell.z;
        out.color.set(cell.color);
        out.glow =
          0.44 +
          hash(i + Math.floor(t * 0.7 + hash(i) * 8)) * 0.34 +
          Math.exp(-(((age - 1.4) / 0.35) ** 2)) * 0.5;
      },
      shot: (age) =>
        orbit(33, 9, -0.3 + Math.sin(age * 0.4) * 0.16, [0, 8.4, 2]),
      bit: (t) => ({
        x: 0,
        y: 0.5 + Math.max(0, Math.sin(t * 5.5)) * 1.1,
        z: 9,
        tall: 7.6,
        turn: -0.2,
        pose: "cheer",
      }),
    },

    final: {
      color: badge.color,
      confetti: true,
      place: calendar((day, i, t) => {
        const wave = Math.exp(-(((day.week - ((t * 9) % 70)) / 3) ** 2));
        return levelGlow(day) * 0.7 + wave * 0.35 + (hash(i) - 0.5) * 0.05;
      }),
      shot: (age) => {
        const z = 14 - Math.sin(age * 0.1) * 10;
        return { from: [-13, 16, z + 22], to: [-1.5, 0.4, z - 2] };
      },
    },
  };
}

const branchLanes = (branch: boolean) => (branch ? 4 : 5);
const FLAME = new THREE.Color("#ffd24a");
const MERGED = new THREE.Color("#d9a8ff");
const easeInOut = (t: number) => t * t * (3 - 2 * t);

/** The front half of a hollow ball. */
function orbCells() {
  const R = 6.4;
  const cells: Array<{ x: number; y: number; z: number; crater: boolean }> = [];
  for (let x = -7; x <= 7; x++)
    for (let y = -7; y <= 7; y++)
      for (let z = 0; z <= 7; z++) {
        const d = Math.hypot(x, y, z);
        if (d > R || d < R - 1.02) continue;
        const crater =
          Math.hypot(x + 2, y - 2) < 1.9 ||
          Math.hypot(x - 3, y + 1) < 1.5 ||
          Math.hypot(x + 1, y + 4) < 1.2;
        cells.push({ x, y, z, crater });
      }
  return cells.sort((a, b) => b.z - a.z).slice(0, DAYS - 24 * 6);
}

/** A fort seen from above: walls, four towers, a gate and the keep. */
function castleCells() {
  const cells: Array<{
    x: number;
    z: number;
    h: number;
    top: boolean;
    keep?: boolean;
  }> = [];
  const R = 9;
  for (let x = -R - 1; x <= R + 1; x++)
    for (let z = -R - 1; z <= R + 1; z++) {
      const ax = Math.abs(x);
      const az = Math.abs(z);
      const ring = Math.max(ax, az);
      const notch = (x + z) % 2 === 0;
      if (ax >= R - 2 && az >= R - 2) {
        const edge =
          ax === R + 1 || az === R + 1 || ax === R - 2 || az === R - 2;
        cells.push({
          x,
          z,
          h: 9 + (edge && notch ? 1.2 : 0),
          top: edge && notch,
        });
      } else if (ring === R) {
        // The gate faces the visitor.
        if (z === R && ax < 2) continue;
        const post = z === R && ax < 4;
        cells.push({
          x,
          z,
          h: (post ? 7 : 5) + (notch ? 1 : 0),
          top: notch,
        });
      } else if (ring <= 3) {
        const edge = ring === 3;
        cells.push({
          x,
          z: z - 1,
          h: 12.5 + (edge && notch ? 1.4 : 0) + (ring === 0 ? 4 : 0),
          top: (edge && notch) || ring === 0,
          keep: true,
        });
      } else if (z > 3 && ax < 2) {
        cells.push({ x, z, h: 0.4, top: true });
      }
    }
  return cells.slice(0, DAYS);
}
