import { describe, expect, it } from "vitest";
import { parseGitHubLookup } from "../src/lib/parse-github-lookup";
import { normalizeGitHubUsername } from "../src/lib/validate-github-username";

describe("parseGitHubLookup", () => {
  it.each([
    "OctoCat",
    "  OctoCat  ",
    "@OctoCat",
    "  @OctoCat  ",
    "https://github.com/OctoCat",
    "  https://github.com/OctoCat/  ",
    "http://github.com/OctoCat",
    "https://www.github.com/OctoCat/",
    "HTTPS://GITHUB.COM/OctoCat",
    "https://github.com/OctoCat?tab=repositories",
    "https://github.com/OctoCat/#readme",
    "github.com/OctoCat",
    "  github.com/OctoCat/  ",
    "www.github.com/OctoCat",
    "GITHUB.COM/OctoCat",
    "github.com/OctoCat?tab=repositories",
  ])("extracts the username from %s", (input) => {
    expect(parseGitHubLookup(input)).toBe("OctoCat");
  });

  it.each([
    "",
    "   ",
    "@@octocat",
    "user_name",
    "user name",
    "-octocat",
    "octocat-",
    "a".repeat(40),
    "https://github.com/",
    "https://github.com/octocat/repository",
    "https://github.com/octocat//",
    "https://github.com/repo/../octocat",
    "https://github.com/%6fctocat",
    "https://github.com/@octocat",
    "https://example.com/octocat",
    "https://github.com.evil.example/octocat",
    "https://evil.example/github.com/octocat",
    "https://github.com@evil.example/octocat",
    "https://user:password@github.com/octocat",
    "https://github.com:8080/octocat",
    "ftp://github.com/octocat",
    "javascript:alert(1)",
    "//github.com/octocat",
    "github.com",
    "github.com/",
    "github.com/octocat/repository",
    "github.com.evil.example/octocat",
    "github.com@evil.example/octocat",
    "github.com:8080/octocat",
    "evil.example/github.com/octocat",
  ])("rejects unsupported input %s", (input) => {
    expect(parseGitHubLookup(input)).toBeNull();
  });

  it("keeps API username validation strict", () => {
    expect(normalizeGitHubUsername("@octocat")).toBeNull();
    expect(normalizeGitHubUsername("https://github.com/octocat")).toBeNull();
    expect(parseGitHubLookup("a".repeat(39))).toBe("a".repeat(39));
  });
});
