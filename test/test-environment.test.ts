import { describe, expect, it } from "vitest";
import {
  ISOLATED_ENV,
  LIVE_EVAL_KEYS,
  isolatedEnvToClear,
} from "./isolated-env";

// CI's test job exports none of these. When a contributor's shell does
// (Codespaces sets GITHUB_TOKEN), test/setup.ts has to clear them, or tests
// take the live-integration path and fail locally while CI stays green.
describe("test environment", () => {
  it.each(isolatedEnvToClear(process.env))("starts without %s", (key) => {
    expect(process.env[key]).toBeUndefined();
  });

  it("lists every integration switch only once", () => {
    expect(new Set(ISOLATED_ENV).size).toBe(ISOLATED_ENV.length);
  });
});

describe("isolatedEnvToClear", () => {
  it("clears every integration switch by default", () => {
    expect(isolatedEnvToClear({})).toEqual([...ISOLATED_ENV]);
    expect(isolatedEnvToClear({ AI_EVAL_LIVE: "0" })).toEqual([
      ...ISOLATED_ENV,
    ]);
  });

  // pnpm eval:ai with AI_EVAL_LIVE=1 asks for real model calls; clearing the
  // keys made every live eval skip.
  it("keeps only the model keys when live evals are requested", () => {
    const cleared = isolatedEnvToClear({ AI_EVAL_LIVE: "1" });
    for (const key of LIVE_EVAL_KEYS) expect(cleared).not.toContain(key);
    expect(cleared).toEqual(
      ISOLATED_ENV.filter((key) => !LIVE_EVAL_KEYS.has(key))
    );
    // Everything else stays isolated, including other AI providers.
    expect(cleared).toContain("GITHUB_TOKEN");
    expect(cleared).toContain("GEMINI_API_KEY");
  });

  it("only names keys that are in ISOLATED_ENV", () => {
    for (const key of LIVE_EVAL_KEYS)
      expect(ISOLATED_ENV as readonly string[]).toContain(key);
  });
});
