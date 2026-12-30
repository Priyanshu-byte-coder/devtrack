import { describe, expect, it } from "vitest";
import {
  findPerson,
  gapAhead,
  portrait,
  suggest,
  toPerson,
  type Person,
} from "@/components/leaderboard/people";

const AVATAR = "https://avatars.githubusercontent.com/u/1?v=4";
const people: Person[] = ["Ada", "linus", "grace", "Adam", "margaret"].map(
  (name, i) => toPerson(name, AVATAR, [900, 899, 700, 700, 12][i])
);

describe("people on the board", () => {
  it("are found by exact name, with or without an @", () => {
    expect(findPerson(people, " @ADA ")).toBe(0);
    expect(findPerson(people, "ad")).toBe(-1);
    expect(findPerson(people, "")).toBe(-1);
  });

  it("are suggested from two letters on, the best match first", () => {
    expect(suggest(people, "a")).toEqual([]);
    expect(suggest(people, "ad")).toEqual(["Ada", "Adam"]);
    expect(suggest(people, "ar")).toEqual(["margaret"]);
  });

  it("travel with a short avatar address and get it back", () => {
    expect(people[0][1]).toBe("u/1?v=4");
    expect(portrait(people[0], 96)).toBe(`${AVATAR}&s=96`);
    const other = toPerson("x", "https://example.com/x.png", 1);
    expect(portrait(other, 96)).toBe("https://example.com/x.png");
  });

  it("know what they need to pass the one ahead", () => {
    const crowd = { people, unit: "points", you: -1 };
    expect(gapAhead(crowd, 0)).toBe("Nobody is ahead.");
    expect(gapAhead(crowd, 1)).toBe("2 more points to pass Ada.");
    // Level with the one ahead: one more is enough, and it is singular.
    expect(gapAhead(crowd, 3)).toBe("1 more point to pass grace.");
    expect(gapAhead(crowd, 4)).toBe("689 more points to pass Adam.");
  });
});
