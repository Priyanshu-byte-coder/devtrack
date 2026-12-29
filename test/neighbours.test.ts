import { describe, expect, it } from "vitest";
import { neighboursOf } from "@/lib/neighbours";

const board = ["a", "b", "c", "d", "e", "f", "g"].map((username, i) => ({
  username,
  scoreV2: 900 - i * 100,
}));
const ranks = (login: string, guest?: { rank: number; scoreV2: number }) =>
  neighboursOf(board, login, guest)?.map((n) => `${n.rank}${n.username}`);

describe("neighboursOf", () => {
  it("puts two ranks on either side", () => {
    expect(ranks("D")).toEqual(["2b", "3c", "4d", "5e", "6f"]);
    expect(neighboursOf(board, "D")?.filter((n) => n.you)).toHaveLength(1);
  });

  it("keeps five at the ends of the board", () => {
    expect(ranks("a")).toEqual(["1a", "2b", "3c", "4d", "5e"]);
    expect(ranks("g")).toEqual(["3c", "4d", "5e", "6f", "7g"]);
  });

  it("adds a guest where they would rank, moving the rest down", () => {
    expect(ranks("new", { rank: 3, scoreV2: 750 })).toEqual([
      "1a",
      "2b",
      "3new",
      "4c",
      "5d",
    ]);
    expect(ranks("last", { rank: 8, scoreV2: 1 })?.at(-1)).toBe("8last");
  });

  it("has no street for someone who isn't ranked", () => {
    expect(neighboursOf(board, "nobody")).toBeNull();
  });
});
