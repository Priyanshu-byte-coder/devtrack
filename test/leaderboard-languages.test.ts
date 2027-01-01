import { describe, expect, it } from "vitest";
import {
  LEADERBOARD_LANGUAGES,
  parseLeaderboardLanguage,
} from "@/lib/leaderboard-languages";

describe("parseLeaderboardLanguage", () => {
  it("accepts every supported language value", () => {
    for (const language of LEADERBOARD_LANGUAGES) {
      expect(parseLeaderboardLanguage(language.value)).toBe(language.value);
    }
  });

  it("normalizes case and surrounding whitespace", () => {
    expect(parseLeaderboardLanguage(" TypeScript ")).toBe("typescript");
    expect(parseLeaderboardLanguage("C++")).toBe("c++");
    expect(parseLeaderboardLanguage("C#")).toBe("c#");
  });

  it("returns null for missing or empty values", () => {
    expect(parseLeaderboardLanguage(null)).toBeNull();
    expect(parseLeaderboardLanguage(undefined)).toBeNull();
    expect(parseLeaderboardLanguage("")).toBeNull();
    expect(parseLeaderboardLanguage("   ")).toBeNull();
  });

  it("returns null for unsupported languages", () => {
    expect(parseLeaderboardLanguage("cobol")).toBeNull();
    expect(parseLeaderboardLanguage("typescriptt")).toBeNull();
  });

  it("rejects values carrying extra GitHub search qualifiers", () => {
    expect(parseLeaderboardLanguage("typescript is:private")).toBeNull();
    expect(parseLeaderboardLanguage("python user:someone")).toBeNull();
    expect(parseLeaderboardLanguage("go;rm")).toBeNull();
  });
});
