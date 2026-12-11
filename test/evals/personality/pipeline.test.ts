// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  mergeTimeLabel,
  personalityReportPrompt,
} from "../../../src/lib/ai-prompts";
import { buildFallbackReport } from "../../../src/lib/personality-analysis";
import { parsePersonalityAiReport } from "../../../src/lib/personality-ai-report";
import { buildPersonalityPromptInput, PERSONALITY_CASES } from "./cases";

describe("personality report pipeline (offline)", () => {
  it.each(PERSONALITY_CASES)(
    "computes deterministic dimensions and prompt for: $name",
    ({ metrics }) => {
      const { dimensions: dims, params } = buildPersonalityPromptInput(metrics);
      const prompt = personalityReportPrompt(params);

      expect(prompt).toContain(dims.workingStyle);
      expect(prompt).toContain(dims.commitPattern);
      expect(prompt).toContain(dims.collaborationStyle);
      expect(prompt).toContain(`${dims.perfectionismScore}/100`);
      expect(prompt).toContain(
        `active days (365d): ${params.activeDays}, longest streak (365d): ${params.longestStreak}`
      );
      expect(prompt).toContain(metrics.topRepoName);
      expect(prompt).toContain(
        `PRs reviewed (30d): ${metrics.prsReviewed ?? 0}`
      );

      if (metrics.prsMerged === 0) {
        expect(prompt).toContain("no PRs merged in the last 30 days");
      } else {
        expect(prompt).toContain(
          `median merge time (30d): ${mergeTimeLabel(metrics.avgMergeTimeDays)}`
        );
        expect(prompt).not.toMatch(/\b0\.0 days/);
      }

      const fallback = buildFallbackReport(dims, {
        longestStreak: metrics.longestStreak,
        prsMerged: metrics.prsMerged,
      });
      expect(fallback.source).toBe("fallback");
      expect(fallback.archetype.length).toBeGreaterThan(0);
      expect(fallback.strengths.length).toBeGreaterThan(0);
    }
  );

  it("gives a median merge time under an hour in hours, not as 0.0 days", () => {
    const fast = PERSONALITY_CASES.find(
      (c) => c.name === "merges own PRs within minutes"
    )!;
    const prompt = personalityReportPrompt(
      buildPersonalityPromptInput(fast.metrics).params
    );
    expect(prompt).toContain(
      "PRs merged (30d): 9, median merge time (30d): under 1 hour"
    );
  });

  it.each([
    ["truncated JSON", '{"archetype": "The Night Owl", "tagline": "Fast'],
    ["empty string", "   "],
    [
      "missing required fields",
      JSON.stringify({ archetype: "The Builder", strengths: ["Fast"] }),
    ],
    [
      "empty strengths array",
      JSON.stringify({
        archetype: "The Builder",
        tagline: "Steady.",
        description: "You ship every day. Keep going.",
        strengths: [],
        funFact: "You love TypeScript.",
      }),
    ],
  ])("parsePersonalityAiReport rejects %s", (_label, raw) => {
    expect(parsePersonalityAiReport(raw)).toBeNull();
  });
});
