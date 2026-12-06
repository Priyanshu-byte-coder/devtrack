// @vitest-environment node
import { describe, expect, it } from "vitest";
import { generateWeeklySummary } from "../../../src/lib/anthropic";
import { CASES } from "./cases";
import { gradeSummary } from "./checks";

// Calls the real model and costs money, so it only runs when asked for.
const live =
  process.env.AI_EVAL_LIVE === "1" && Boolean(process.env.ANTHROPIC_API_KEY);

describe.skipIf(!live)("weekly summary eval (live model)", () => {
  it.each(CASES)(
    "follows the prompt rules: $name",
    async ({ metrics }) => {
      const summary = await generateWeeklySummary(metrics);

      expect(summary).not.toBeNull();
      expect(gradeSummary(summary!, metrics), summary!).toEqual([]);
    },
    100_000
  );
});
