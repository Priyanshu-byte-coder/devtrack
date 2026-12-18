// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  mergeTimeLabel,
  personalityReportPrompt,
} from "../../../src/lib/ai-prompts";
import { buildFallbackReport } from "../../../src/lib/personality-analysis";
import { parsePersonalityAiReport } from "../../../src/lib/personality-ai-report";
import { parseUserData } from "../prompt-data";
import { buildPersonalityPromptInput, PERSONALITY_CASES } from "./cases";

describe("personality report pipeline (offline)", () => {
  it.each(PERSONALITY_CASES)(
    "computes deterministic dimensions and prompt for: $name",
    async ({ metrics }) => {
      const { dimensions: dims, params } = buildPersonalityPromptInput(metrics);
      const sent = parseUserData(personalityReportPrompt(params).data);

      expect(sent.workingStyle).toBe(dims.workingStyle);
      expect(sent.commitPattern).toBe(dims.commitPattern);
      expect(sent.collaborationStyle).toBe(dims.collaborationStyle);
      expect(sent.perfectionismScore).toBe(dims.perfectionismScore);
      expect(sent.activeDays365d).toBe(params.activeDays);
      expect(sent.longestStreak365d).toBe(params.longestStreak);
      expect(sent.topRepository).toBe(metrics.topRepoName);
      expect(sent.prsReviewed30d).toBe(metrics.prsReviewed ?? 0);

      if (metrics.prsMerged === 0) {
        expect(sent.medianPrMergeTime30d).toBe(
          "no PRs merged in the last 30 days"
        );
      } else {
        expect(sent.medianPrMergeTime30d).toBe(
          mergeTimeLabel(metrics.avgMergeTimeDays)
        );
      }

      const fallback = await buildFallbackReport(dims, {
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
    const sent = parseUserData(
      personalityReportPrompt(buildPersonalityPromptInput(fast.metrics).params)
        .data
    );
    expect(sent.prsMerged30d).toBe(9);
    expect(sent.medianPrMergeTime30d).toBe("under 1 hour");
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
