import { describe, expect, it } from "vitest";
import { ISOLATED_ENV } from "./isolated-env";

// CI's test job exports none of these. When a contributor's shell does
// (Codespaces sets GITHUB_TOKEN), test/setup.ts has to clear them, or tests
// take the live-integration path and fail locally while CI stays green.
describe("test environment", () => {
  it.each(ISOLATED_ENV)("starts without %s", (key) => {
    expect(process.env[key]).toBeUndefined();
  });

  it("lists every integration switch only once", () => {
    expect(new Set(ISOLATED_ENV).size).toBe(ISOLATED_ENV.length);
  });
});
