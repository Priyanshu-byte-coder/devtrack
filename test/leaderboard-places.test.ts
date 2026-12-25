import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// unstable_cache needs a Next request; here it just runs the loader.
vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => unknown) => fn,
}));

type Call = { method: string; args: unknown[] };
const calls: Call[] = [];
let rows: Array<Record<string, unknown>> = [];

// A query builder that records every filter and resolves to `rows`.
function builder() {
  const chain: Record<string, unknown> = {};
  for (const method of [
    "select",
    "order",
    "eq",
    "ilike",
    "or",
    "limit",
    "maybeSingle",
  ]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return chain;
    };
  }
  chain.then = (resolve: (value: unknown) => unknown) =>
    resolve({ data: rows, error: null });
  return chain;
}

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: () => builder() },
}));

import {
  filterLeaderboardByPlace,
  hasPlaceFilter,
  loadBoardPlaces,
  loadPlaceMembers,
  loadPlacePlayers,
  loadViewerPlace,
  myRanks,
  narrowToPlayers,
  parsePlaceFilter,
  placeFilterKey,
  placeScope,
  rankInPlace,
  summarizePlaces,
  viewerGroups,
  PLACE_TOP_PLAYERS,
  qualifyingPlaces,
  rankPlaces,
  withoutHiddenNames,
} from "@/lib/leaderboard-places";
import type { LeaderboardEntry, LeaderboardPayload } from "@/lib/leaderboard";

function entry(username: string, rank: number): LeaderboardEntry {
  return {
    id: `id-${username}`,
    rank,
    username,
    avatarUrl: "",
    profileUrl: `/u/${username}`,
    streak: 10 - rank,
    commits: 100 - rank,
    prs: 10 - rank,
    score: 1000 - rank,
    isSponsor: false,
  };
}

const board: LeaderboardPayload = {
  generatedAt: "2026-12-19T00:00:00.000Z",
  refreshSeconds: 10800,
  leaders: {
    streak: ["ana", "Ben", "cy", "dee"].map((u, i) => entry(u, i + 1)),
    commits: ["Ben", "ana", "dee", "cy"].map((u, i) => entry(u, i + 1)),
    prs: ["cy", "dee", "ana", "Ben"].map((u, i) => entry(u, i + 1)),
  },
};

beforeEach(() => {
  calls.length = 0;
  rows = [];
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("parsePlaceFilter", () => {
  it("validates and normalizes each part", () => {
    expect(parsePlaceFilter({ country: "in", region: "gujarat" })).toEqual({
      country: "IN",
      region: "Gujarat",
    });
    expect(parsePlaceFilter({ college: "  Nirma  University " })).toEqual({
      college: "Nirma University",
    });
    expect(parsePlaceFilter({})).toEqual({});
    expect(
      parsePlaceFilter({
        country: "IN",
        region: "Karnataka",
        city: "bangalore",
      })
    ).toEqual({ country: "IN", region: "Karnataka", city: "Bengaluru" });
  });

  it("rejects bad values instead of ignoring them", () => {
    expect(parsePlaceFilter({ country: "XX" })).toBeNull();
    expect(parsePlaceFilter({ region: "Gujarat" })).toBeNull();
    expect(parsePlaceFilter({ country: "IN", region: "Atlantis" })).toBeNull();
    expect(parsePlaceFilter({ college: "x".repeat(200) })).toBeNull();
    expect(parsePlaceFilter({ city: "Pune" })).toBeNull();
    expect(
      parsePlaceFilter({ country: "IN", city: "x".repeat(81) })
    ).toBeNull();
  });

  it("keys filters the same whatever the spelling", () => {
    expect(placeFilterKey({ college: "Nirma University" })).toBe(
      placeFilterKey({ college: "nirma  university" })
    );
    expect(placeFilterKey({})).toBe("");
    expect(hasPlaceFilter({ region: "x" })).toBe(false);
    expect(placeFilterKey({ country: "IN", city: "Pune" })).not.toBe(
      placeFilterKey({ country: "IN" })
    );
  });

  it("distinguishes a blank region from a city search across regions", async () => {
    const city = { country: "US", city: "Portland" };
    const blank = parsePlaceFilter({ ...city, region: "" });
    expect(blank).toEqual({ ...city, region: "" });
    expect(viewerGroups(city).city).toEqual(blank);
    expect(placeFilterKey(blank!)).not.toBe(placeFilterKey(city));

    rows = [
      { id: "1", github_login: "blank", country: "US", region: null, city: "Portland" },
      { id: "2", github_login: "oregon", country: "US", region: "Oregon", city: "Portland" },
      { id: "3", github_login: "maine", country: "US", region: "Maine", city: "Portland" },
      { id: "4", github_login: "other", country: "US", region: null, city: "Austin" },
    ];
    expect(await loadPlacePlayers(blank!)).toEqual(new Set(["blank"]));
    expect(await loadPlacePlayers(city)).toEqual(
      new Set(["blank", "oregon", "maine"])
    );
  });

  it("names the board a filter opens", () => {
    expect(placeScope({})).toBe("world");
    expect(placeScope({ country: "IN" })).toBe("country");
    expect(placeScope({ country: "IN", region: "Gujarat" })).toBe("state");
    expect(
      placeScope({ country: "IN", region: "Gujarat", city: "Surat" })
    ).toBe("city");
    expect(placeScope({ college: "Nirma University" })).toBe("college");
  });
});

describe("narrowing the board", () => {
  it("keeps only the place's players and re-ranks every board", () => {
    const narrowed = narrowToPlayers(board, new Set(["ben", "dee"]));
    expect(narrowed.leaders.streak.map((e) => [e.username, e.rank])).toEqual([
      ["Ben", 1],
      ["dee", 2],
    ]);
    expect(narrowed.leaders.prs.map((e) => e.username)).toEqual(["dee", "Ben"]);
  });

  it("queries opted-in public players in the place", async () => {
    rows = [
      {
        id: "1",
        github_login: "Ana",
        country: "IN",
        region: "Gujarat",
        college: null,
      },
    ];
    const narrowed = await filterLeaderboardByPlace(board, {
      country: "IN",
      region: "Gujarat",
    });
    expect(narrowed.leaders.commits.map((e) => e.username)).toEqual(["ana"]);
    expect(calls).toEqual(
      expect.arrayContaining([
        { method: "eq", args: ["is_public", true] },
        { method: "eq", args: ["leaderboard_opt_in", true] },
        { method: "order", args: ["created_at", { ascending: true }] },
        { method: "order", args: ["id", { ascending: true }] },
        { method: "limit", args: [1000] },
      ])
    );
    expect(calls.some((call) => call.args[0] === "country")).toBe(false);
  });

  it("matches a city case-insensitively within the cohort", async () => {
    rows = [
      { id: "1", github_login: "ana", country: "IN", city: "pune" },
      { id: "2", github_login: "ben", country: "IN", city: "Surat" },
    ];
    const narrowed = await filterLeaderboardByPlace(board, {
      country: "IN",
      city: "Pune",
    });
    expect(narrowed.leaders.commits.map((entry) => entry.username)).toEqual([
      "ana",
    ]);
  });

  it("matches a college by its normalized key within the cohort", async () => {
    rows = [
      { id: "1", github_login: "ana", college: "nirma university" },
      { id: "2", github_login: "ben", college: "Other University" },
    ];
    const narrowed = await filterLeaderboardByPlace(board, {
      college: "Nirma  University",
    });
    expect(narrowed.leaders.commits.map((entry) => entry.username)).toEqual([
      "ana",
    ]);
  });

  it("leaves the board alone without a place", async () => {
    expect(await filterLeaderboardByPlace(board, {})).toBe(board);
    expect(calls).toHaveLength(0);
  });
});

describe("rankInPlace", () => {
  const ordered = board.leaders.streak; // ana, Ben, cy, dee

  it("gives an insider their rank in the place", () => {
    expect(rankInPlace(ordered, new Set(["ben", "dee"]), "dee")).toEqual({
      rank: 2,
      total: 2,
      inPlace: true,
    });
  });

  it("gives an outsider the rank they'd have", () => {
    expect(rankInPlace(ordered, new Set(["ben", "dee"]), "ana")).toEqual({
      rank: 1,
      total: 3,
      inPlace: false,
    });
    expect(rankInPlace(ordered, new Set(["ana", "ben"]), "CY")).toEqual({
      rank: 3,
      total: 3,
      inPlace: false,
    });
  });

  it("ranks first in an empty place", () => {
    expect(rankInPlace(ordered, new Set(), "cy")).toEqual({
      rank: 1,
      total: 1,
      inPlace: false,
    });
  });

  it("is null for someone not on the board", () => {
    expect(rankInPlace(ordered, new Set(["ana"]), "zed")).toBeNull();
  });
});

describe("places on the board", () => {
  it("counts countries, states and colleges, most players first", () => {
    const summary = summarizePlaces([
      {
        id: "1",
        github_login: "a",
        country: "IN",
        region: "Gujarat",
        city: "Ahmedabad",
        college: "Nirma University",
      },
      {
        id: "2",
        github_login: "b",
        country: "IN",
        region: "gujarat",
        city: "ahmedabad",
        college: "nirma university",
      },
      {
        id: "3",
        github_login: "c",
        country: "IN",
        region: "Karnataka",
        city: null,
        college: "Nirma University",
      },
      {
        id: "4",
        github_login: "d",
        country: "US",
        region: null,
        city: "Austin",
        college: null,
      },
    ]);
    expect(summary.countries).toEqual([
      { code: "IN", count: 3 },
      { code: "US", count: 1 },
    ]);
    expect(summary.regions).toEqual([
      { country: "IN", region: "Gujarat", count: 2 },
      { country: "IN", region: "Karnataka", count: 1 },
    ]);
    expect(summary.cities).toEqual([
      { country: "IN", region: "Gujarat", city: "Ahmedabad", count: 2 },
      { country: "US", region: null, city: "Austin", count: 1 },
    ]);
    // Listed under the spelling most of its players use.
    expect(summary.colleges).toEqual([{ name: "Nirma University", count: 3 }]);
  });

  it("returns empty lists when the lookup fails", async () => {
    const { supabaseAdmin } = await import("@/lib/supabase");
    const spy = vi.spyOn(supabaseAdmin, "from").mockImplementation(() => {
      throw new Error("down");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await loadBoardPlaces()).toEqual({
      countries: [],
      regions: [],
      cities: [],
      colleges: [],
    });
    spy.mockRestore();
    error.mockRestore();
  });
});

describe("my ranks", () => {
  const ordered = ["ana", "Ben", "cy", "dee"].map((u, i) => entry(u, i + 1));

  it("gives each of the viewer's own boards", () => {
    expect(
      viewerGroups({
        country: "IN",
        region: "Gujarat",
        city: "Surat",
        college: "Nirma University",
      })
    ).toEqual({
      country: { country: "IN" },
      state: { country: "IN", region: "Gujarat" },
      city: { country: "IN", region: "Gujarat", city: "Surat" },
      college: { college: "Nirma University" },
    });
    expect(viewerGroups(null)).toEqual({});
  });

  it("ranks the viewer worldwide and on each board they set", async () => {
    // Every place query returns ana and the viewer, cy.
    rows = [
      {
        id: "1",
        github_login: "ana",
        country: "IN",
        college: "Nirma University",
      },
      {
        id: "3",
        github_login: "cy",
        country: "IN",
        college: "Nirma University",
      },
    ];
    const ranks = await myRanks(ordered, "CY", {
      country: "IN",
      college: "Nirma University",
    });
    expect(ranks.map((r) => [r.scope, r.rank, r.total])).toEqual([
      ["world", 3, 4],
      ["country", 2, 2],
      ["college", 2, 2],
    ]);
  });

  it("counts the viewer in a board's cached list that predates them", async () => {
    rows = [{ id: "1", github_login: "ana", country: "IN" }];
    const ranks = await myRanks(ordered, "dee", { country: "IN" });
    expect(ranks[1]).toMatchObject({ scope: "country", rank: 2, total: 2 });
  });

  it("is empty for someone not on the board", async () => {
    expect(await myRanks(ordered, "zed", { country: "IN" })).toEqual([]);
  });
});

describe("ranking places", () => {
  const member = (
    login: string,
    place: {
      country?: string;
      region?: string;
      city?: string;
      college?: string;
    }
  ) => ({
    github_login: login,
    country: place.country ?? null,
    region: place.region ?? null,
    city: place.city ?? null,
    college: place.college ?? null,
  });
  const board = (scores: Record<string, number>) =>
    Object.entries(scores).map(([username, score]) => ({ username, score }));
  const score = (entry: { score: number }) => entry.score;

  it("adds up only each place's best players", () => {
    // Six players at A: only the best PLACE_TOP_PLAYERS count.
    const scores: Record<string, number> = { b1: 900, b2: 800 };
    const members = [
      member("b1", { college: "College B" }),
      member("b2", { college: "college  b" }),
    ];
    for (let i = 0; i < PLACE_TOP_PLAYERS + 1; i += 1) {
      scores[`a${i}`] = 100;
      members.push(member(`a${i}`, { college: "College A" }));
    }
    const ranked = rankPlaces(board(scores), score, members, "college");
    expect(
      ranked.map((p) => [p.filter.college, p.rank, p.total, p.players])
    ).toEqual([
      ["College B", 1, 1700, 2],
      ["College A", 2, PLACE_TOP_PLAYERS * 100, PLACE_TOP_PLAYERS + 1],
    ]);
    expect(ranked[0].top.map((p) => p.username)).toEqual(["b1", "b2"]);
  });

  it("groups states and cities within their country, case-insensitively", () => {
    const members = [
      member("x", { country: "IN", region: "Gujarat", city: "Ahmedabad" }),
      member("y", { country: "IN", region: "gujarat", city: "ahmedabad" }),
      member("z", { country: "US", region: "Gujarat", city: "Ahmedabad" }),
      member("w", { college: "Nirma University" }),
    ];
    const scores = board({ x: 10, y: 20, z: 5, w: 50 });
    const states = rankPlaces(scores, score, members, "state");
    expect(states.map((p) => [p.filter.country, p.total])).toEqual([
      ["IN", 30],
      ["US", 5],
    ]);
    const cities = rankPlaces(scores, score, members, "city");
    expect(cities).toHaveLength(2);
    // A player with only a college is in no country.
    expect(rankPlaces(scores, score, members, "country")).toHaveLength(2);
  });

  it("opens the blank-state city board with exactly the players counted in Places", async () => {
    const members = [
      member("or", { country: "US", region: "Oregon", city: "Portland" }),
      member("blank-a", { country: "US", city: "Portland" }),
      member("hidden-state", {
        country: "US",
        region: "Shit State",
        city: "Portland",
      }),
      member("me", { country: "US", region: "Maine", city: "Portland" }),
    ];
    rows = members.map((player) => ({ ...player, id: player.github_login }));
    const scores = board({ or: 10, "blank-a": 8, "hidden-state": 7, me: 5 });
    const ranked = rankPlaces(scores, score, await loadPlaceMembers(), "city");
    const blankState = ranked.find(({ filter }) => filter.region === "");
    expect(blankState?.players).toBe(2);
    expect(await loadPlacePlayers(blankState!.filter)).toEqual(
      new Set(["blank-a", "hidden-state"])
    );
  });

  it("gives tied places the same rank and leaves out players off the board", () => {
    const members = [
      member("p", { country: "IN" }),
      member("q", { country: "DE" }),
      member("r", { country: "US" }),
      member("gone", { country: "FR" }),
    ];
    const ranked = rankPlaces(
      board({ p: 10, q: 10, r: 4 }),
      score,
      members,
      "country"
    );
    expect(ranked.map((p) => [p.filter.country, p.rank])).toEqual([
      ["DE", 1],
      ["IN", 1],
      ["US", 3],
    ]);
  });
});

describe("qualifyingPlaces", () => {
  const standing = (key: string, total: number, players: number) => ({
    key,
    filter: { college: key },
    rank: 0,
    total,
    players,
    top: [],
  });

  it("drops one-player places and ranks the rest again, ties shared", () => {
    const kept = qualifyingPlaces([
      standing("solo", 900, 1),
      standing("a", 800, 3),
      standing("b", 800, 2),
      standing("lone", 500, 1),
      standing("c", 400, 5),
    ]);
    expect(kept.map((s) => [s.key, s.rank])).toEqual([
      ["a", 1],
      ["b", 1],
      ["c", 3],
    ]);
  });

  it("leaves the input untouched", () => {
    const input = [standing("a", 10, 2)];
    qualifyingPlaces(input);
    expect(input[0].rank).toBe(0);
  });
});

describe("withoutHiddenNames", () => {
  it("drops typed names that can't be shown and keeps the rest", () => {
    expect(
      withoutHiddenNames({
        id: "1",
        github_login: "x",
        country: "US",
        region: "California",
        city: "Shit City",
        college: "Fuck University",
      })
    ).toEqual({
      id: "1",
      github_login: "x",
      country: "US",
      region: "California",
      city: null,
      college: null,
    });
  });
});

describe("loadViewerPlace", () => {
  afterEach(() => {
    rows = [];
  });

  it("drops names that open no board, so Local never lands on World", async () => {
    // maybeSingle resolves to one row.
    rows = {
      country: "IN",
      region: "Atlantis",
      city: "Pune",
      college: "Fuck University",
    } as unknown as typeof rows;
    expect(await loadViewerPlace("someone")).toEqual({
      country: "IN",
      city: "Pune",
    });
  });

  it("keeps a valid place as saved", async () => {
    rows = {
      country: "IN",
      region: "Gujarat",
      city: "Ahmedabad",
      college: "Nirma University",
    } as unknown as typeof rows;
    expect(await loadViewerPlace("someone")).toEqual({
      country: "IN",
      region: "Gujarat",
      city: "Ahmedabad",
      college: "Nirma University",
    });
  });

  it("is null when only hidden names are left", async () => {
    rows = {
      country: null,
      region: null,
      city: null,
      college: "Fuck University",
    } as unknown as typeof rows;
    expect(await loadViewerPlace("someone")).toBeNull();
  });
});
