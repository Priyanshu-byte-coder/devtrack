// @vitest-environment node
import { describe, expect, it } from "vitest";
import { weeklyProductivityPrompt } from "../../../src/lib/ai-prompts";
import { groqChatCompletion } from "../../../src/lib/groq";
import { readGroqText } from "../../../src/lib/groq-response";
import { CASES } from "./cases";
import { gradeMentorSummary } from "./checks";

const live =
  process.env.AI_EVAL_LIVE === "1" && Boolean(process.env.GROQ_API_KEY);

describe.skipIf(!live)("ai-mentor eval (live model)", () => {
  it.each(CASES)(
    "follows the prompt rules: $name",
    async ({ params }) => {
      const res = await groqChatCompletion(
        {
          max_tokens: 300,
          messages: [
            { role: "user", content: weeklyProductivityPrompt(params) },
          ],
        },
        { signal: AbortSignal.timeout(30_000) }
      );
      expect(res.ok).toBe(true);
      const summary = readGroqText(await res.json(), "ai-mentor-eval");
      expect(summary).not.toBe("");
      expect(gradeMentorSummary(summary, params), summary).toEqual([]);
    },
    100_000
  );
});
