import { describe, expect, it } from "vitest";
import { nextDuel } from "@/components/compare/nextDuel";

const duel = { left: "Ann", right: "Bob", winner: "right" as const };

describe("the duel offered under a finished one", () => {
  it("dares guests to beat the winner, with their own name left to fill in", () => {
    expect(nextDuel({ ...duel, viewer: null })).toMatchObject({
      title: "Think you can beat @Bob?",
      defaultLeft: "",
      defaultRight: "Bob",
    });
  });

  it("puts a signed-in reader up against the winner", () => {
    expect(nextDuel({ ...duel, winner: "left", viewer: "cat" })).toMatchObject({
      title: "You vs @Ann",
      defaultLeft: "cat",
      defaultRight: "Ann",
    });
  });

  it("names no winner after a draw", () => {
    for (const viewer of [null, "cat"]) {
      expect(nextDuel({ ...duel, winner: null, viewer })).toMatchObject({
        title: "Your turn",
        defaultLeft: viewer ?? "",
        defaultRight: "Ann",
      });
    }
  });

  it("gives the two fighters a rematch, whatever the case of their name", () => {
    expect(nextDuel({ ...duel, viewer: "bob" })).toMatchObject({
      title: "Rematch",
      defaultLeft: "bob",
      defaultRight: "",
    });
  });
});
