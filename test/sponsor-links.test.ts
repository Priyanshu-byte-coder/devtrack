import { readFileSync } from "node:fs";
import { join } from "node:path";
import yaml from "js-yaml";
import { describe, expect, it } from "vitest";
import { PLACEMENT_SPONSORS, SPONSOR_LINKS } from "@/lib/sponsor-links";

describe("sponsor links", () => {
  it("points to the same GitHub and one-time funding destinations as FUNDING.yml", () => {
    const funding = yaml.load(
      readFileSync(join(__dirname, "../.github/FUNDING.yml"), "utf8")
    ) as { github: string[]; custom: string[] };

    expect(
      funding.github.map((login) => `https://github.com/sponsors/${login}`)
    ).toContain(SPONSOR_LINKS.github);
    expect(funding.custom).toContain(SPONSOR_LINKS.chai);
  });

  it("uses secure external links for funding and configured placements", () => {
    for (const link of Object.values(SPONSOR_LINKS)) {
      expect(new URL(link).protocol).toBe("https:");
    }
    // An empty list is a valid configuration when the placement is unoccupied.
    expect(Array.isArray(PLACEMENT_SPONSORS)).toBe(true);
    for (const sponsor of PLACEMENT_SPONSORS) {
      expect(sponsor.name.trim()).not.toBe("");
      expect(sponsor.tagline.trim()).not.toBe("");
      expect(new URL(sponsor.url).protocol).toBe("https:");
    }
  });
});
