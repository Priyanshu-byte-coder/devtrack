import { describe, expect, it } from "vitest";
import { languageSharesByCommits } from "@/lib/language-shares";

// Byte counts from GitHub's /repos/{owner}/{repo}/languages on 5 Dec 2026.
const DEVTRACK = {
  TypeScript: 4_705_089,
  JavaScript: 197_391,
  PLpgSQL: 96_616,
  CSS: 59_845,
  Dockerfile: 2_926,
  Python: 2_840,
  HTML: 2_340,
  Shell: 73,
};
const SHAP_TOP_FIVE = {
  "Jupyter Notebook": 139_577_795,
  Python: 1_698_600,
  "C++": 222_045,
  JavaScript: 56_669,
  Cuda: 17_460,
};
const SMALL_PYTHON_PROJECT = { Python: 20_000 };

describe("languageSharesByCommits", () => {
  it("ranks a contributor's own language first, not the big repo's", () => {
    // One merged PR here and 50 commits to a 20 KB Python project. Summing
    // bytes gave TypeScript 92.6% and left Python out of the top three.
    const shares = languageSharesByCommits([
      { commits: 1, languages: DEVTRACK },
      { commits: 50, languages: SMALL_PYTHON_PROJECT },
    ]);

    expect(shares.slice(0, 2)).toEqual([
      { name: "Python", bytes: 22_840, percentage: 98 },
      { name: "TypeScript", bytes: 4_705_089, percentage: 1.8 },
    ]);
  });

  it("doesn't let one commit to a 140 MB notebook repo take over", () => {
    // Summing bytes gave Jupyter Notebook 98.6% and Python 1.2%.
    const shares = languageSharesByCommits([
      { commits: 1, languages: SHAP_TOP_FIVE },
      { commits: 50, languages: SMALL_PYTHON_PROJECT },
    ]);

    expect(shares[0]).toMatchObject({ name: "Python", percentage: 98.1 });
    expect(shares[1]).toMatchObject({
      name: "Jupyter Notebook",
      percentage: 1.9,
    });
  });

  it("moves with the number of commits", () => {
    const top = (devtrackCommits: number) =>
      languageSharesByCommits([
        { commits: devtrackCommits, languages: DEVTRACK },
        { commits: 50, languages: SMALL_PYTHON_PROJECT },
      ])[0];

    expect(top(1).name).toBe("Python");
    expect(top(200)).toMatchObject({ name: "TypeScript", percentage: 74.3 });
  });

  it("splits a repository's commits by its byte shares", () => {
    const shares = languageSharesByCommits([
      { commits: 10, languages: { TypeScript: 800, CSS: 200 } },
    ]);

    expect(shares).toEqual([
      { name: "TypeScript", bytes: 800, percentage: 80 },
      { name: "CSS", bytes: 200, percentage: 20 },
    ]);
  });

  it("adds a language's bytes and commits across repositories", () => {
    const shares = languageSharesByCommits([
      { commits: 3, languages: { Go: 100 } },
      { commits: 1, languages: { Go: 300, Rust: 300 } },
    ]);

    expect(shares).toEqual([
      { name: "Go", bytes: 400, percentage: 87.5 },
      { name: "Rust", bytes: 300, percentage: 12.5 },
    ]);
  });

  it("skips repositories without commits or language data", () => {
    expect(
      languageSharesByCommits([
        { commits: 0, languages: { Rust: 1_000_000 } },
        { commits: 5, languages: {} },
        { commits: Number.NaN, languages: { Go: 10 } },
      ])
    ).toEqual([]);
    expect(languageSharesByCommits([])).toEqual([]);
  });

  it("ignores zero and malformed byte counts", () => {
    const shares = languageSharesByCommits([
      {
        commits: 2,
        languages: {
          Python: 100,
          Shell: 0,
          Bogus: "12" as unknown as number,
        },
      },
    ]);

    expect(shares).toEqual([{ name: "Python", bytes: 100, percentage: 100 }]);
  });

  it("orders equal shares by name", () => {
    const shares = languageSharesByCommits([
      { commits: 1, languages: { Zig: 50, Ada: 50 } },
    ]);

    expect(shares.map((s) => s.name)).toEqual(["Ada", "Zig"]);
  });

  it("handles language names that are Object.prototype keys", () => {
    const shares = languageSharesByCommits([
      { commits: 1, languages: { constructor: 10, toString: 30 } },
    ]);

    expect(shares).toEqual([
      { name: "toString", bytes: 30, percentage: 75 },
      { name: "constructor", bytes: 10, percentage: 25 },
    ]);
  });
});
