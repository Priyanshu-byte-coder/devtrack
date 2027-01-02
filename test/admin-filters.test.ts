import { describe, expect, it } from "vitest";
import {
  lastPage,
  parseFilters,
  playersHref,
  toQuery,
  type RawParams,
} from "@/lib/admin/filters";

const parse = (href: string) =>
  parseFilters(
    Object.fromEntries(new URL(href, "http://localhost").searchParams)
  );

describe("player filters", () => {
  it("come back from the URL as they went in", () => {
    const filters = parseFilters({
      q: " @octo ",
      tier: "legend,gold,nonsense",
      status: "hidden",
      country: "IN",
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
      country: "IN",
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

  it("keep the plain URL plain", () => {
    expect(playersHref(parseFilters({}))).toBe("/admin/players");
  });

  it.each<RawParams>([
    { sort: "email" },
    { status: "banned" },
    { country: "india" },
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
  ])("ignore what can't be read: %j", (params) => {
    expect(parseFilters(params)).toEqual(parseFilters({}));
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
