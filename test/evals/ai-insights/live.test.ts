// @vitest-environment node
import { describe, expect, it } from "vitest";
import { aiMaxTokensFor } from "../../../src/lib/ai-language";
import { weeklyProductivityPrompt } from "../../../src/lib/ai-prompts";
import { groqChatCompletion } from "../../../src/lib/groq";
import { readGroqText } from "../../../src/lib/groq-response";
import { buildMentorPromptParams, MENTOR_CASES, MENTOR_NOW } from "./cases";
import { gradeMentorSummary } from "./checks";

// Calls the real model and costs quota, so it only runs when asked for.
const live =
  process.env.AI_EVAL_LIVE === "1" && Boolean(process.env.GROQ_API_KEY);

describe.skipIf(!live)("ai-insights mentor eval (live model)", () => {
  it.each(MENTOR_CASES)(
    "follows the prompt rules: $name",
    async ({ metrics }) => {
      const params = buildMentorPromptParams(metrics, MENTOR_NOW);
      const { system, data } = weeklyProductivityPrompt({
        ...params,
        locale: "en",
      });
      const res = await groqChatCompletion(
        {
          max_tokens: aiMaxTokensFor("en", 300),
          messages: [
            { role: "system", content: system },
            { role: "user", content: data },
          ],
        },
        { feature: "ai_mentor", signal: AbortSignal.timeout(30_000) }
      );

      expect(res.ok).toBe(true);
      const summary = readGroqText(await res.json(), "ai-insights-eval");
      expect(summary.length).toBeGreaterThan(0);
      expect(gradeMentorSummary(summary, params), summary).toEqual([]);
    },
    100_000
  );
});
