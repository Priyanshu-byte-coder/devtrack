import { describe, expect, it } from "vitest";
import {
  boardAncestor,
  boardTrail,
  parsePlaceKind,
  scopeTabFilter,
} from "@/lib/leaderboard-nav";

const ahmedabad = { country: "IN", region: "Gujarat", city: "Ahmedabad" };

describe("parsePlaceKind", () => {
  it("reads singular and plural kinds, any case", () => {
    expect(parsePlaceKind("city")).toBe("city");
    expect(parsePlaceKind("cities")).toBe("city");
    expect(parsePlaceKind("Countries")).toBe("country");
    expect(parsePlaceKind("states")).toBe("state");
    expect(parsePlaceKind("regions")).toBe("state");
    expect(parsePlaceKind("colleges")).toBe("college");
  });

  it("ignores anything else", () => {
    expect(parsePlaceKind(undefined)).toBeNull();
    expect(parsePlaceKind("")).toBeNull();
    expect(parsePlaceKind("planets")).toBeNull();
    expect(parsePlaceKind("constructor")).toBeNull();
  });
});

describe("boardAncestor", () => {
  it("finds a city board's country and state", () => {
    expect(boardAncestor(ahmedabad, "country")).toEqual({ country: "IN" });
    expect(boardAncestor(ahmedabad, "state")).toEqual({
      country: "IN",
      region: "Gujarat",
    });
    expect(boardAncestor(ahmedabad, "city")).toEqual(ahmedabad);
    expect(boardAncestor(ahmedabad, "college")).toBeNull();
  });

  it("has nothing narrower than the open board", () => {
    expect(boardAncestor({ country: "IN" }, "state")).toBeNull();
    expect(boardAncestor({ country: "IN" }, "city")).toBeNull();
    expect(boardAncestor({}, "country")).toBeNull();
  });

  it("keeps a college on its own", () => {
    const college = { college: "Nirma University" };
    expect(boardAncestor(college, "college")).toEqual(college);
    expect(boardAncestor(college, "country")).toBeNull();
  });

  it("keeps a blank state on a city board", () => {
    const blank = { country: "US", region: "", city: "Portland" };
    expect(boardAncestor(blank, "city")).toEqual(blank);
    expect(boardAncestor(blank, "state")).toBeNull();
  });
});

describe("scopeTabFilter", () => {
  const viewer = {
    country: "IN",
    region: "Maharashtra",
    city: "Pune",
    college: "COEP",
  };

  it("goes up from the open board before going to the viewer's own", () => {
    expect(scopeTabFilter("state", ahmedabad, viewer)).toEqual({
      country: "IN",
      region: "Gujarat",
    });
    expect(scopeTabFilter("country", ahmedabad, null)).toEqual({
      country: "IN",
    });
  });

  it("falls back to the viewer's own board, then the picker", () => {
    expect(scopeTabFilter("college", ahmedabad, viewer)).toEqual({
      college: "COEP",
    });
    expect(scopeTabFilter("city", { country: "IN" }, viewer)).toEqual({
      country: "IN",
      region: "Maharashtra",
      city: "Pune",
    });
    expect(scopeTabFilter("city", {}, null)).toBeNull();
    expect(scopeTabFilter("college", ahmedabad, null)).toBeNull();
  });
});

describe("boardTrail", () => {
  it("walks from World down to a city", () => {
    expect(boardTrail(ahmedabad).map((step) => step.label)).toEqual([
      "World",
      "India",
      "Gujarat",
      "Ahmedabad",
    ]);
    expect(boardTrail(ahmedabad)[2].filter).toEqual({
      country: "IN",
      region: "Gujarat",
    });
  });

  it("is just World on the world board", () => {
    expect(boardTrail({})).toEqual([
      { scope: "world", filter: {}, label: "World" },
    ]);
  });

  it("puts a college straight under World", () => {
    expect(
      boardTrail({ college: "Nirma University" }).map((step) => step.scope)
    ).toEqual(["world", "college"]);
  });

  it("skips the state of a city with none", () => {
    expect(
      boardTrail({ country: "US", region: "", city: "Portland" }).map(
        (step) => step.label
      )
    ).toEqual(["World", "United States", "Portland"]);
  });
});
