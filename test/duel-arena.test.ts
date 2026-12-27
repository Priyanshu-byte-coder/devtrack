import { describe, expect, it } from "vitest";
import {
  face,
  fromRow,
  indexOf,
  matches,
  nth,
  toRow,
  type Fighter,
} from "@/components/compare/arena/fighters";
import { readNames } from "@/components/compare/arena/names";

const AVATAR = "https://avatars.githubusercontent.com/u/1?v=4";

function fighter(name: string, avatar = AVATAR): Fighter {
  return {
    name,
    avatar,
    score: 700,
    tier: 3,
    commits: 10,
    prs: 4,
    reviews: 2,
    streak: 5,
    level: 7,
    xp: 900,
  };
}

describe("readNames", () => {
  it("leads two names or profile links to their duel", () => {
    expect(readNames("@Octocat", "https://github.com/torvalds")).toEqual({
      path: "/compare/octocat-vs-torvalds",
    });
  });

  it("asks for a valid name on both sides", () => {
    for (const [left, right] of [
      ["", "torvalds"],
      ["octocat", "not a user!"],
      ["octocat/repo", "torvalds"],
    ])
      expect(readNames(left, right).error).toMatch(/for each player/);
  });

  it("asks for two different developers, whatever the case", () => {
    expect(readNames("octocat", "@OctoCat").error).toMatch(/two different/);
  });
});

describe("fighters", () => {
  it("survive the trip to the browser", () => {
    for (const each of [
      fighter("octocat"),
      fighter("elsewhere", "https://example.com/a.png"),
    ])
      expect(fromRow(toRow(each))).toEqual(each);
  });

  it("ask GitHub, and only GitHub, for another size of picture", () => {
    expect(face(AVATAR, 80)).toBe(`${AVATAR}&s=80`);
    expect(face("https://example.com/a.png", 80)).toBe(
      "https://example.com/a.png"
    );
  });

  it("are found by name, exact names first, then by how names start", () => {
    const board = ["my-octo", "octocat", "octo", "torvalds"].map((name) =>
      fighter(name)
    );
    expect(indexOf(board, " @OCTO ")).toBe(2);
    expect(indexOf(board, "oct")).toBe(-1);
    expect(indexOf(board, "")).toBe(-1);
    expect(matches(board, "octo")).toEqual([2, 1, 0]);
    expect(matches(board, "")).toEqual([]);
  });

  it("have ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 102, 111].map(nth)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "102nd",
      "111th",
    ]);
  });
});
