import { TIERS, TIER_THRESHOLDS, type Tier } from "@/lib/gamification/scoring";
import { BIT_HEIGHT } from "./bit";
import { GLYPHS, HEART, ICONS, TROPHY, type Palette } from "./pixels";

/** One block per day of a GitHub year. */
export const BLOCKS = 365;

/** Where one block belongs in a formation, in block units. */
export interface BlockTarget {
  kind: "dust" | "shape" | "tier" | "vs" | "orbit";
  x: number;
  y: number;
  z: number;
  size: number;
  color: string;
  glow: number;
  /** 0..1: when it joins, so shapes build up instead of popping in. */
  order: number;
  /** Tier index ("tier"), side, -1 or 1 ("vs"), or ring index ("orbit"). */
  group: number;
  /** Graph column, for the light sweep; or the angle on a ring ("orbit"). */
  wave?: number;
}

export interface Formation {
  targets: BlockTarget[];
  width: number;
  height: number;
}

export type FormationName =
  | "dust"
  | "graph"
  | "tiers"
  | "vs"
  | "trophy"
  | "heart"
  | "one"
  | "question"
  | "orbit"
  | `icon${number}`;

export const TIER_COLORS: Record<Tier, string> = {
  bronze: "#d9803f",
  silver: "#a9b9d6",
  gold: "#ffbe2e",
  platinum: "#2fe0cd",
  diamond: "#4b86ff",
  legend: "#b257ff",
};

/** Tower heights follow the real thresholds: one block per 50 points. */
export const TIER_HEIGHTS = TIERS.map((tier) =>
  Math.max(1, Math.round(TIER_THRESHOLDS[tier] / 50))
);

/**
 * The finale: the whole year in orbit around Bit, in three rings that add up
 * to 365 blocks. Speeds are in radians per second, tilts in radians.
 */
export const RINGS = [
  {
    radius: 10.4,
    columns: 61,
    rows: 3,
    speed: 0.32,
    tilt: [0.3, -0.24],
    colors: ["#26b84a", "#12853f", "#4df06a"],
  },
  {
    radius: 13,
    columns: 56,
    rows: 2,
    speed: -0.24,
    tilt: [0.16, 0.34],
    colors: ["#ff6d14", "#c2410c", "#ffb01f"],
  },
  {
    radius: 15.5,
    columns: 70,
    rows: 1,
    speed: 0.17,
    tilt: [0.42, 0.1],
    colors: ["#19c8ff", "#1668c9", "#7a4bff"],
  },
] as const;

const CONTRIBUTION = ["#1a2236", "#0f5a33", "#12853f", "#26b84a", "#4df06a"];
const CONTRIBUTION_GLOW = [0.05, 0.25, 0.4, 0.6, 1];

type Cell = Partial<BlockTarget> & Pick<BlockTarget, "x" | "y" | "z" | "color">;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Very light blocks would bloom into a white blur, so they don't glow. */
function glowFor(color: string, glow: number) {
  const n = parseInt(color.slice(1), 16);
  const luma =
    (0.21 * (n >> 16) + 0.72 * ((n >> 8) & 255) + 0.07 * (n & 255)) / 255;
  return luma > 0.72 ? 0 : glow;
}

export function createFormations(random: () => number) {
  const noise = Array.from({ length: BLOCKS }, () => [
    random(),
    random(),
    random(),
  ]);
  const shuffled = noise
    .map((_, i) => i)
    .sort((a, b) => noise[a][0] - noise[b][0]);

  const dust = (i: number): BlockTarget => {
    const [a, b, c] = noise[i];
    return {
      kind: "dust",
      x: (a * 2 - 1) * 1.25,
      y: b,
      z: -3 - c * 15,
      size: 0.05 + a * b * 0.22,
      color: c > 0.8 ? "#ff7a1a" : c > 0.55 ? "#22d8ff" : "#33508f",
      glow: 0.9,
      order: a,
      group: 0,
    };
  };

  /** Puts the shape's cells on random blocks; the rest stay as dust. */
  const fill = (cells: Cell[], by: "x" | "y" = "y"): BlockTarget[] => {
    const targets = noise.map((_, i) => dust(i));
    const along = cells.map((c) => c[by]);
    const min = Math.min(...along);
    const span = Math.max(...along) - min || 1;
    cells.slice(0, BLOCKS).forEach((cell, n) => {
      const base: BlockTarget = {
        kind: "shape",
        size: 0.93,
        glow: 0.12,
        group: 0,
        order: (cell[by] - min) / span,
        ...cell,
      };
      base.glow = glowFor(base.color, base.glow);
      targets[shuffled[n]] = base;
    });
    return targets;
  };

  const fromPixels = (
    rows: string[],
    palette: Palette,
    { scale = 1, depth = 3, glow = 0.16 } = {}
  ) => {
    const px: Array<[number, number, string]> = [];
    rows.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (ch === ".") return;
        for (let a = 0; a < scale; a++)
          for (let b = 0; b < scale; b++)
            px.push([x * scale + a, y * scale + b, ch]);
      })
    );
    const layers = clamp(Math.floor(BLOCKS / px.length), 1, depth);
    const xs = px.map((p) => p[0]);
    const ys = px.map((p) => p[1]);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    const cells: Cell[] = [];
    for (let z = 0; z < layers; z++)
      for (const [x, y, ch] of px)
        cells.push({
          x: x - (x0 + x1) / 2,
          y: (y0 + y1) / 2 - y,
          z: (layers - 1) / 2 - z,
          color: palette[ch] ?? palette["#"],
          glow,
        });
    return { cells, width: x1 - x0 + 1, height: y1 - y0 + 1 };
  };

  const shape = (
    art: { cells: Cell[]; width: number; height: number },
    by: "x" | "y" = "y"
  ): Formation => ({
    targets: fill(art.cells, by),
    width: art.width,
    height: art.height,
  });

  const build = (name: FormationName): Formation => {
    if (name.startsWith("icon")) {
      const icon = ICONS[Number(name.slice(4))];
      return shape(fromPixels(icon.px, icon.pal, { glow: 0.2 }));
    }
    switch (name) {
      case "graph": {
        const cells: Cell[] = noise.map((_, i) => {
          const week = Math.floor(i / 7);
          const day = i % 7;
          const season = 0.5 + 0.5 * Math.sin(week * 0.33 + 1.2);
          const weekend = day === 0 || day === 6 ? 0.45 : 1;
          const level = clamp(
            Math.floor((random() * 0.75 + season * 0.55) * weekend * 4.6 - 0.6),
            0,
            4
          );
          return {
            x: week - 26,
            y: 3 - day,
            z: level * 0.42,
            color: CONTRIBUTION[level],
            glow: CONTRIBUTION_GLOW[level],
            size: 0.86,
            wave: week,
          };
        });
        return { targets: fill(cells, "x"), width: 53, height: 7 };
      }
      case "tiers": {
        const cells: Cell[] = [];
        TIERS.forEach((tier, group) => {
          const height = TIER_HEIGHTS[group];
          for (let y = 0; y < height; y++)
            for (let x = -1; x <= 1; x++)
              for (let z = 0; z < 2; z++)
                cells.push({
                  kind: "tier",
                  group,
                  x,
                  y,
                  z: z - 0.5,
                  color: TIER_COLORS[tier],
                  glow: y === height - 1 ? 0.75 : 0.12,
                });
        });
        return { targets: fill(cells), width: 6, height: 18 };
      }
      case "vs": {
        const letter = (glyph: string, color: string, group: number) =>
          fromPixels(
            GLYPHS[glyph],
            { "#": color },
            { scale: 2, glow: 0.3 }
          ).cells.map((c): Cell => ({ ...c, kind: "vs", group }));
        return {
          targets: fill([
            ...letter("V", "#ff6d14", -1),
            ...letter("S", "#19c8ff", 1),
          ]),
          width: 10,
          height: 14,
        };
      }
      case "trophy":
        return shape(
          fromPixels(
            TROPHY,
            { "#": "#ffb81f", o: "#ffe08a", b: "#4a5a86", s: "#c4cce0" },
            { glow: 0.14 }
          )
        );
      case "heart":
        return shape(
          fromPixels(HEART, { "#": "#ff3d5e", o: "#ff9db0" }, { glow: 0.22 })
        );
      case "one":
        return shape(
          fromPixels(
            GLYPHS["#"].map(
              (row, i) => `${row}.${GLYPHS["1"][i].replaceAll("#", "o")}`
            ),
            { "#": "#7a4bff", o: "#c9b8ff" },
            { scale: 2, depth: 2, glow: 0.26 }
          ),
          "x"
        );
      case "question":
        return shape(
          fromPixels(
            GLYPHS["?"],
            { "#": "#19c8ff" },
            { scale: 3, depth: 2, glow: 0.2 }
          )
        );
      case "orbit": {
        const cells = RINGS.flatMap(
          ({ radius, columns, rows, colors }, group) =>
            Array.from({ length: columns * rows }, (_, i): Cell => {
              const shade = Math.floor(random() ** 1.4 * colors.length);
              return {
                kind: "orbit",
                group,
                x: radius,
                y: (i % rows) - (rows - 1) / 2,
                z: 0,
                wave: (Math.floor(i / rows) / columns) * Math.PI * 2,
                color: colors[shade],
                glow: 0.3 + 0.2 * shade,
                size: 0.86,
              };
            })
        );
        return { targets: fill(cells), width: 31, height: BIT_HEIGHT };
      }
      default:
        return { targets: noise.map((_, i) => dust(i)), width: 1, height: 1 };
    }
  };

  const cache = new Map<FormationName, Formation>();
  return (name: FormationName): Formation => {
    let formation = cache.get(name);
    if (!formation) cache.set(name, (formation = build(name)));
    return formation;
  };
}
