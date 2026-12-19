import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
}));

import {
  profileCacheTagHeaders,
  publicProfileTag,
} from "@/lib/public-profile-tags";

describe("publicProfileTag", () => {
  it("trims whitespace and lowercases the username", () => {
    expect(publicProfileTag("  OctoCat  ")).toBe("public-profile:octocat");
    expect(publicProfileTag("\tHubot\n")).toBe("public-profile:hubot");
  });
});

describe("profileCacheTagHeaders", () => {
  it("dedupes logins case-insensitively and drops blank entries", () => {
    const headers = profileCacheTagHeaders([
      " OctoCat ",
      "octocat",
      "",
      "   ",
      "Hubot",
      " HUBOT ",
    ]);

    expect(headers).toEqual({
      "Vercel-Cache-Tag": "public-profile:octocat,public-profile:hubot",
      "Netlify-Cache-Tag": "public-profile:octocat,public-profile:hubot",
    });
  });

  it("returns no headers for an empty list", () => {
    expect(profileCacheTagHeaders([])).toEqual({});
  });

  it("returns no headers when every login is blank", () => {
    expect(profileCacheTagHeaders(["", "   ", "\t\n"])).toEqual({});
  });
});
