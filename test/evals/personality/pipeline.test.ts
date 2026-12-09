// @vitest-environment node
import { describe, expect, it } from "vitest";
import { personalityReportPrompt } from "../../../src/lib/ai-prompts";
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
          `median merge time (30d): ${metrics.avgMergeTimeDays.toFixed(1)} days`
        );
      }

      const fallback = buildFallbackReport(dims, {
        topRepoName: metrics.topRepoName,
        longestStreak: metrics.longestStreak,
        prsMerged: metrics.prsMerged,
      });
      expect(fallback.source).toBe("fallback");
      expect(fallback.archetype.length).toBeGreaterThan(0);
      expect(fallback.strengths.length).toBeGreaterThan(0);
    }
  );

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
