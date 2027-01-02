import { describe, expect, it } from "vitest";
import {
  changeFilters,
  cleanQuery,
  COLUMNS,
  columnSort,
  insightsHref,
  lastPage,
  parseFilters,
  parseInsights,
  parsePlaces,
  pickCountries,
  placePlayersHref,
  placesHref,
  playersHref,
  PRESETS,
  RANGE_KEYS,
  readParams,
  toQuery,
  type RawParams,
} from "@/lib/admin/filters";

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
      source: "dev.to",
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
      source: "dev.to",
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

  it("change to what the page will answer with", () => {
    const start = parseFilters({
      country: "IN",
      region: "Gujarat",
      source: "whatsapp",
      checked: "0",
      cols: "college,rank",
      page: "4",
    });
    const next = changeFilters(start, {
      tiers: ["legend", "gold"],
      q: "@octo",
    });
    expect(next).toEqual({
      ...start,
      tiers: ["gold", "legend"],
      q: "octo",
      page: 1,
    });
    expect(parse(playersHref(next))).toEqual(next);
    // A second change builds on the first.
    expect(changeFilters(next, { source: undefined, tiers: [] })).toEqual({
      ...start,
      q: "octo",
      source: undefined,
      page: 1,
    });
    expect(changeFilters(start, { countries: ["IN", "US"] }).region).toBe(
      undefined
    );
  });

  it("have presets that survive the URL", () => {
    for (const { label, filters } of PRESETS)
      expect(parse(playersHref(filters)), label).toMatchObject(filters);
    expect(new Set(PRESETS.map((p) => playersHref(p.filters))).size).toBe(
      PRESETS.length
    );
  });

  it("sort by the columns that hold a number or a date", () => {
    expect(COLUMNS.filter((column) => !columnSort(column))).toEqual([
      "status",
      "tier",
      "country",
      "region",
      "city",
      "college",
      "source",
    ]);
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
    { source: "WhatsApp" },
    { source: "<b>" },
    { source: "a".repeat(81) },
    { score_min: "-1" },
    { score_min: "1e9" },
    { commits_max: "9999999999" },
    { joined_from: "2027-02-31" },
    { joined_to: "yesterday" },
    { new: "9999" },
    { page: "0" },
    { tier: "" },
    { q: "  " },
    { q: "\0@" },
  ])("ignore what can't be read: %j", (params) => {
    expect(parseFilters(params)).toEqual(parseFilters({}));
  });

  it("cut a long search between characters", () => {
    expect(cleanQuery(`@${"a".repeat(38)}\u{1F600}b`)).toBe(
      `${"a".repeat(38)}\u{1F600}`
    );
  });

  it("know the last page with rows", () => {
    expect([0, 1, 50, 51, 100, 101].map(lastPage)).toEqual([1, 1, 1, 2, 2, 3]);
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
    expect(toQuery(parseFilters({ source: "whatsapp" })).source).toBe(
      "whatsapp"
    );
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
      // Not those in a Surat that has a state: they are another row.
      region: "(none)",
      city: "Surat",
    });
    expect(
      parse(placePlayersHref("city", { ...city, region: "Gujarat" })).region
    ).toBe("Gujarat");
    const college = { ...city, key: "iit bombay", country: null };
    const open = (country: string | null) =>
      parse(placePlayersHref("college", { ...college, country }));
    expect(open(null)).toEqual(parseFilters({ college: "iit bombay" }));
    expect(open("IN")).toEqual(
      parseFilters({ college: "iit bombay", country: "IN" })
    );
  });
});
