import { describe, expect, it } from "vitest";
import {
  FRAMES,
  frameToPaths,
  frameToRuns,
  runsToPaths,
} from "@/components/buddy/sprites";

/** Paints path data back onto a grid, so drawings can be compared pixel by pixel. */
function paint(
  paths: { color: string; d: string }[],
  width: number,
  height: number
): string[][] {
  const grid = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => ".")
  );
  for (const { color, d } of paths) {
    for (const [, x, y, w] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) {
      for (let i = 0; i < Number(w); i++) {
        expect(grid[Number(y)][Number(x) + i]).toBe(".");
        grid[Number(y)][Number(x) + i] = color;
      }
    }
  }
  return grid;
}

function expected(rows: readonly string[], palette: Record<string, string>) {
  return rows.map((row) =>
    [...row].map((c) => (c === "." || !palette[c] ? "." : palette[c]))
  );
}

describe("frameToPaths", () => {
  it("draws exactly the pixels of the grid, one path per colour", () => {
    const rows = ["..XXX..", ".XHHXX.", "XHHXXXX", "...X..."];
    const palette = { X: "#111", H: "#eee" };
    const paths = frameToPaths(rows, palette);
    expect(paths.map((p) => p.color).sort()).toEqual(["#111", "#eee"]);
    expect(paint(paths, 7, 4)).toEqual(expected(rows, palette));
  });

  it("matches every frame of Bit", () => {
    for (const rows of Object.values(FRAMES)) {
      const paths = frameToPaths(rows);
      const colors = new Set(frameToRuns(rows).map((r) => r.color));
      expect(paths).toHaveLength(colors.size);
      const runs = frameToRuns(rows);
      const fromRuns = paint(runsToPaths(runs), rows[0].length, rows.length);
      const grid = Array.from({ length: rows.length }, () =>
        Array.from({ length: rows[0].length }, () => ".")
      );
      for (const r of runs)
        for (let i = 0; i < r.width; i++) grid[r.y][r.x + i] = r.color;
      expect(fromRuns).toEqual(grid);
    }
  });

  it("returns nothing for an empty grid", () => {
    expect(frameToPaths(["...", "..."], { X: "#000" })).toEqual([]);
  });
});
