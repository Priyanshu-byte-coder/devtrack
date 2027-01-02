import { describe, expect, it } from "vitest";
import {
  insightsHref,
  parseFilters,
  parseInsights,
  parsePlaces,
  pickCountries,
  placePlayersHref,
  placesHref,
  playersHref,
  RANGE_KEYS,
  readParams,
  toQuery,
  type RawParams,
} from "@/lib/admin/filters";
import { jobStates } from "@/lib/admin/jobs";

const params = (href: string) =>
  readParams(new URL(href, "http://localhost").searchParams);
const parse = (href: string) => parseFilters(params(href));

describe("player filters", () => {
  it("come back from the URL as they went in", () => {
    const filters = parseFilters({
      q: " @octo ",
      tier: "legend,gold,nonsense",
      status: "hidden",
      country: "IN",
      region: "Gujarat",
      city: "Surat",
      college: " Nirma   University",
      place: "college",
      checked: "0",
      cols: "college,rank",
      joined_from: "2027-01-01",
      score_min: "0",
      commits_max: "500",
      flagged: "1",
      sponsor: "1",
      sort: "rate",
      dir: "asc",
      page: "3",
    });
    expect(filters).toEqual({
      q: "octo",
      tiers: ["gold", "legend"],
      status: "hidden",
      countries: ["IN"],
      region: "Gujarat",
      city: "Surat",
      college: "nirma university",
      place: "college",
      checked: false,
      columns: ["rank", "college"],
      joined_from: "2027-01-01",
      score_min: 0,
      commits_max: 500,
      flagged: true,
      sponsor: true,
      sort: "rate",
      dir: "asc",
      page: 3,
    });
    expect(parse(playersHref(filters))).toEqual(filters);
  });

  it("have a URL for every range", () => {
    for (const key of RANGE_KEYS)
      expect(parse(playersHref({ [key]: 5 }))[key], key).toBe(5);
  });

  it("drop a state or city that doesn't belong to one country", () => {
    expect(parseFilters({ country: "US,IN", region: "Gujarat" })).toEqual(
      parseFilters({ country: "IN,US" })
    );
    const place = { countries: ["IN"], region: "Gujarat", city: "Surat" };
    for (const countries of [["IN", "US"], ["US"], []])
      expect(pickCountries(place, countries)).toMatchObject({
        region: undefined,
        city: undefined,
      });
    expect(pickCountries(place, ["IN"])).toEqual(place);
  });

  it("keep the plain URL plain", () => {
    expect(playersHref(parseFilters({}))).toBe("/admin/players");
  });

  it.each<RawParams>([
    { sort: "email" },
    { status: "banned" },
    { country: "india" },
    { region: "Gujarat" },
    { place: "moon" },
    { checked: "maybe" },
    { cols: "email" },
    { score_min: "-1" },
    { score_min: "1e9" },
    { commits_max: "9999999999" },
    { joined_from: "2027-02-31" },
    { joined_to: "yesterday" },
    { new: "9999" },
    { page: "0" },
    { tier: "" },
    { q: "  " },
  ])("ignore what can't be read: %j", (params) => {
    expect(parseFilters(params)).toEqual(parseFilters({}));
  });

  it("ask the database for the right page", () => {
    const query = toQuery(parseFilters({ page: "3", new: "7" }), {
      now: Date.parse("2027-01-08T12:00:00Z"),
    });
    expect(query).toMatchObject({
      limit: 50,
      offset: 100,
      joined_from: "2027-01-01T12:00:00.000Z",
    });
    expect(query).not.toHaveProperty("page");
  });
});

describe("the other pages", () => {
  it("come back from their URLs as they went in", () => {
    const insights = parseInsights({ days: "90", country: "IN" });
    expect(insights).toEqual({ days: 90, countries: ["IN"] });
    expect(parseInsights(params(insightsHref(insights)))).toEqual(insights);
    expect(parseInsights({ days: "7000" }).days).toBe(30);

    const places = parsePlaces({
      kind: "city",
      country: "IN",
      q: "sur",
      sort: "new",
      dir: "asc",
      page: "2",
    });
    expect(parsePlaces(params(placesHref(places)))).toEqual(places);
  });

  it("open a place's players", () => {
    const city = { key: "surat", name: "Surat", country: "IN", region: null };
    expect(parse(placePlayersHref("city", city))).toMatchObject({
      countries: ["IN"],
      city: "Surat",
    });
    const college = { ...city, key: "iit bombay", country: null };
    expect(parse(placePlayersHref("college", college)).college).toBe(
      "iit bombay"
    );
  });
});

describe("job states", () => {
  const now = Date.parse("2027-01-02T12:00:00Z");
  const state = (hoursAgo: number, more = {}) =>
    jobStates(
      [
        {
          name: "gamification",
          updated_at: new Date(now - hoursAgo * 3_600_000).toISOString(),
          running: false,
          unfinished: false,
          stopped: false,
          ...more,
        },
      ],
      now
    ).find((job) => job.name === "gamification")?.state;

  it("tell a late job from a running or unfinished one", () => {
    expect(state(12)).toBe("ok");
    expect(state(31)).toBe("late");
    expect(state(0, { running: true })).toBe("running");
    expect(state(1, { unfinished: true })).toBe("unfinished");
    expect(state(1, { stopped: true })).toBe("unfinished");
    expect(state(31, { stopped: true })).toBe("late");
  });

  it("report a job that never ran", () => {
    expect(jobStates([], now).every((job) => job.state === "never")).toBe(true);
  });
});
