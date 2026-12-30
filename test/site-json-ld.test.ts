import { describe, expect, it } from "vitest";
import {
  BRAND_PROFILES,
  ORGANIZATION_ID,
  organizationRef,
  siteJsonLd,
  softwareApplicationJsonLd,
} from "../src/lib/seo/json-ld";

type Node = Record<string, unknown>;

const blocks = [...siteJsonLd(), softwareApplicationJsonLd()] as Node[];
const organization = blocks.find((b) => b["@type"] === "Organization")!;

describe("home page structured data", () => {
  it("has exactly one Organization, under the shared id", () => {
    const orgs = blocks.filter((b) => b["@type"] === "Organization");
    expect(orgs).toHaveLength(1);
    expect(organization["@id"]).toBe(ORGANIZATION_ID);
  });

  it("points the website and the app at that Organization", () => {
    for (const type of ["WebSite", "SoftwareApplication"]) {
      const node = blocks.find((b) => b["@type"] === type)!;
      expect((node.publisher as Node)["@id"]).toBe(ORGANIZATION_ID);
    }
  });

  it("describes the logo as an image Google can use", () => {
    const logo = organization.logo as Node;
    expect(logo["@type"]).toBe("ImageObject");
    expect(String(logo.url)).toMatch(/^https:\/\/.+\.png$/);
    expect(logo.width).toBeGreaterThanOrEqual(112);
    expect(logo.height).toBeGreaterThanOrEqual(112);
  });

  it("lists only absolute https profile links, without duplicates", () => {
    expect(organization.sameAs).toEqual(BRAND_PROFILES);
    for (const url of BRAND_PROFILES) expect(url).toMatch(/^https:\/\//);
    expect(new Set(BRAND_PROFILES).size).toBe(BRAND_PROFILES.length);
  });

  it("makes up no postal address", () => {
    expect(organization).not.toHaveProperty("address");
  });
});

describe("organizationRef", () => {
  it("carries the shared id and a name, so pages without the full block still name the publisher", () => {
    expect(organizationRef()).toMatchObject({
      "@type": "Organization",
      "@id": ORGANIZATION_ID,
      name: "DevTrack",
    });
  });
});
