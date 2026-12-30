import { describe, expect, it } from "vitest";
import { safeCallbackPath } from "@/lib/safe-callback-url";

const ORIGIN = "https://devtrack.live";

describe("safeCallbackPath", () => {
  it("keeps paths and same-site URLs, as a path", () => {
    expect(safeCallbackPath("/wrapped?year=2026", ORIGIN)).toBe(
      "/wrapped?year=2026"
    );
    expect(
      safeCallbackPath("https://devtrack.live/wrapped#share", ORIGIN)
    ).toBe("/wrapped#share");
    expect(safeCallbackPath("/claim/abc", ORIGIN)).toBe("/claim/abc");
  });

  it("refuses other sites, however they are written", () => {
    for (const value of [
      "https://evil.example/x",
      "//evil.example/x",
      "/\\evil.example/x",
      "http://devtrack.live/wrapped",
      "javascript:alert(1)",
      "/x/..//evil.example",
      "https://devtrack.live//evil.example",
    ]) {
      expect(safeCallbackPath(value, ORIGIN)).toBe("/dashboard");
    }
  });

  it("refuses auth and API routes, and falls back when empty", () => {
    expect(safeCallbackPath("/auth/signin", ORIGIN)).toBe("/dashboard");
    expect(safeCallbackPath("/api/auth/signout", ORIGIN)).toBe("/dashboard");
    expect(safeCallbackPath(null, ORIGIN)).toBe("/dashboard");
    expect(safeCallbackPath("", ORIGIN, "/")).toBe("/");
  });
});
