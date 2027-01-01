/** Pictures made of blocks: the year in figures and one badge per class. */

const FIGURES: Record<string, string[]> = {
  "0": ["###", "#.#", "#.#", "#.#", "###"],
  "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["###", "..#", "###", "#..", "###"],
  "3": ["###", "..#", "###", "..#", "###"],
  "4": ["#.#", "#.#", "###", "..#", "..#"],
  "5": ["###", "#..", "###", "..#", "###"],
  "6": ["###", "#..", "###", "#.#", "###"],
  "7": ["###", "..#", "..#", ".#.", ".#."],
  "8": ["###", "#.#", "###", "#.#", "###"],
  "9": ["###", "#.#", "###", "..#", "###"],
};

const FIGURE_BLOCKS = 2;

/** "2026" as two storeys of figures, 20 over 26, front layer first. */
export function yearGlyph(year: number) {
  const cells: Array<{ x: number; y: number; z: number }> = [];
  const digits = String(year).padStart(4, "0");
  for (const z of [0, -1])
    [...digits].forEach((digit, i) => {
      const left = i % 2 ? 0.75 : -6.25;
      const bottom = i < 2 ? 11.4 : 0;
      FIGURES[digit].forEach((row, r) =>
        [...row].forEach((mark, c) => {
          if (mark !== "#") return;
          for (let a = 0; a < FIGURE_BLOCKS; a++)
            for (let b = 0; b < FIGURE_BLOCKS; b++)
              cells.push({
                x: left + c * FIGURE_BLOCKS + a,
                y: bottom + (4 - r) * FIGURE_BLOCKS + b,
                z,
              });
        })
      );
    });
  return cells;
}

interface Badge {
  color: string;
  palette: Record<string, string>;
  rows: string[];
}

const BADGES: Record<string, Badge> = {
  weekend_warrior: {
    color: "#ff7a2b",
    palette: { a: "#ff4f2b", b: "#ff9a2b", c: "#ffe27a" },
    rows: [
      ".....a.......",
      ".....aa......",
      "....aaa..a...",
      "...aaaaa.a...",
      "..aaabaaaaa..",
      ".aaabbbaaaa..",
      ".aabbbbbaaaa.",
      "aaabbcbbbaaa.",
      "aabbbccbbbaa.",
      "aabbcccbbbaa.",
      "aabbccccbbaa.",
      ".aabcccccbaa.",
      "..aabccccaa..",
      "...aabbbaa...",
    ],
  },
  night_architect: {
    color: "#9d7bff",
    palette: { a: "#8f6bff", b: "#d8ccff", c: "#ffe27a" },
    rows: [
      "....aaaa.....",
      "..aabba......",
      ".aabba....c..",
      ".abba....ccc.",
      "aabba.....c..",
      "abbba........",
      "abbba........",
      "abbbba.......",
      "aabbbba....a.",
      ".abbbbbaaaaa.",
      ".aabbbbbbba..",
      "..aabbbbaa...",
      "....aaaa.....",
    ],
  },
  sprint_builder: {
    color: "#ffd21a",
    palette: { a: "#ffb81a", b: "#fff07a" },
    rows: [
      "......aaaaa..",
      ".....abbba...",
      "....abbba....",
      "...abbba.....",
      "..abbbaaaa...",
      ".abbbbbbba...",
      ".aaaabbba....",
      "....abbba....",
      "...abbba.....",
      "...abba......",
      "..abba.......",
      "..aba........",
      ".aaa.........",
      ".aa..........",
    ],
  },
  silent_architect: {
    color: "#22d8ff",
    palette: { a: "#1b9fd6", b: "#0d5c8a", c: "#e6fbff" },
    rows: [
      "...aaaaaaa...",
      "..aaaaaaaaa..",
      ".aaaaaaaaaaa.",
      ".aaaaaaaaaaa.",
      ".abbbbbbbbba.",
      ".abccbbbccba.",
      ".abccbbbccba.",
      ".abbbbbbbbba.",
      ".aaaaaaaaaaaa",
      ".aaaaaaaaa.aa",
      "..aaaaaaa..a.",
      "...aaaaa.....",
    ],
  },
  consistency_monk: {
    color: "#2fdc6c",
    palette: { a: "#1fae55", b: "#ffd86b", c: "#9dffc2" },
    rows: [
      "aaaaaaaaaaa",
      ".acccccccca",
      ".acccccccca",
      ".abbbbbbbba",
      "..abbbbbba.",
      "...abbbba..",
      "....abba...",
      "....aba....",
      "....acba...",
      "...accbca..",
      "..acccbcca.",
      ".accbbbbcca",
      ".abbbbbbbba",
      "aaaaaaaaaaa",
    ],
  },
};

const STAR: Badge = {
  color: "#ff5fae",
  palette: { a: "#ff5fae", b: "#ffd0e6" },
  rows: [
    "......a......",
    "......a......",
    ".....aba.....",
    ".....aba.....",
    "aaaaabbbaaaaa",
    ".aabbbbbbbaa.",
    "..aabbbbbaa..",
    "...abbbbba...",
    "...abbbbba...",
    "..aabbabbaa..",
    "..abaa.aaba..",
    ".aaa.....aaa.",
  ],
};

/** The picture for a coding personality, two blocks deep. */
export function personaGlyph(id: string | undefined) {
  const badge = BADGES[id ?? ""] ?? STAR;
  const width = badge.rows[0].length;
  const cells: Array<{ x: number; y: number; z: number; color: string }> = [];
  for (const z of [0, -1])
    badge.rows.forEach((row, r) =>
      [...row].forEach((mark, c) => {
        if (mark !== ".")
          cells.push({
            x: c - (width - 1) / 2,
            y: badge.rows.length - r,
            z,
            color: badge.palette[mark],
          });
      })
    );
  return { color: badge.color, cells };
}
