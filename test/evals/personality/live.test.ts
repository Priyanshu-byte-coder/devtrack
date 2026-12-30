// @vitest-environment node
import { describe, expect, it } from "vitest";
import { personalityReportPrompt } from "../../../src/lib/ai-prompts";
import { groqChatCompletion } from "../../../src/lib/groq";
import { readGroqReply } from "../../../src/lib/groq-response";
import { buildPersonalityPromptInput, PERSONALITY_CASES } from "./cases";
import { gradePersonalityReport } from "./checks";

// Calls the real model and costs quota, so it only runs when asked for.
const live =
  process.env.AI_EVAL_LIVE === "1" && Boolean(process.env.GROQ_API_KEY);

describe.skipIf(!live)("personality report eval (live model)", () => {
  it.each(PERSONALITY_CASES)(
    "follows the prompt rules: $name",
    async ({ metrics }) => {
      const { params } = buildPersonalityPromptInput(metrics);
      const { system, data } = personalityReportPrompt(params);
      const res = await groqChatCompletion(
        {
          max_tokens: 400,
          temperature: 0.8,
          messages: [
            { role: "system", content: system },
            { role: "user", content: data },
          ],
        },
        { feature: "personality", signal: AbortSignal.timeout(30_000) }
      );

      expect(res.ok).toBe(true);
      const { content, truncated } = readGroqReply(
        await res.json(),
        "personality-eval"
      );
      expect(truncated).toBe(false);
      expect(content.trim().length).toBeGreaterThan(0);
      expect(gradePersonalityReport(content, params), content).toEqual([]);
    },
    100_000
  );
});
