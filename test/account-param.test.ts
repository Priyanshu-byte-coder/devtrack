import { describe, expect, it } from "vitest";
import { matchesOrgPrefix, parseAccountParam } from "@/lib/account-param";

describe("parseAccountParam", () => {
  it("treats null, empty, and whitespace-only values as default account", () => {
    expect(parseAccountParam(null)).toEqual({
      accountId: null,
      orgName: null,
      isCombined: false,
    });
    expect(parseAccountParam("")).toEqual({
      accountId: null,
      orgName: null,
      isCombined: false,
    });
    expect(parseAccountParam("   ")).toEqual({
      accountId: null,
      orgName: null,
      isCombined: false,
    });
  });

  it("parses combined mode", () => {
    expect(parseAccountParam("combined")).toEqual({
      accountId: null,
      orgName: null,
      isCombined: true,
    });
  });

  it("passes plain numeric or non-org account IDs through intact", () => {
    expect(parseAccountParam("111")).toEqual({
      accountId: "111",
      orgName: null,
      isCombined: false,
    });
    expect(parseAccountParam("org/user+1")).toEqual({
      accountId: "org/user+1",
      orgName: null,
      isCombined: false,
    });
  });

  it("parses valid org:<githubId>:<orgLogin> selectors", () => {
    expect(parseAccountParam("org:111:acme-org")).toEqual({
      accountId: "111",
      orgName: "acme-org",
      isCombined: false,
    });
    expect(parseAccountParam("org:222:my_company")).toEqual({
      accountId: "222",
      orgName: "my_company",
      isCombined: false,
    });
  });

  it.each([
    "org:",
    "org:111:",
    "org::acme-org",
    "org:111",
    "org:111:acme-org:extra",
    "org:combined:acme-org",
    "org:111:acme/org",
    "org:111:acme?q=1",
    "org:111:acme org",
  ])("returns null for malformed org selector %s", (malformed) => {
    expect(parseAccountParam(malformed)).toBeNull();
  });

  it("re-exports parseAccountParam from github-accounts", async () => {
    const mod = await import("@/lib/github-accounts");
    expect(mod.parseAccountParam("org:111:acme-org")).toEqual({
      accountId: "111",
      orgName: "acme-org",
      isCombined: false,
    });
  });
});

describe("matchesOrgPrefix", () => {
  it("matches owner/repo case-insensitively without prefix collisions", () => {
    expect(matchesOrgPrefix("Acme-Org/api", "acme-org")).toBe(true);
    expect(matchesOrgPrefix("acme-org-2/api", "acme-org")).toBe(false);
    expect(matchesOrgPrefix("alice/dotfiles", "acme-org")).toBe(false);
  });
});
