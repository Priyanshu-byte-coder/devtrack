// @vitest-environment node
import { describe, expect, it } from "vitest";
import { personalityReportPrompt } from "../../../src/lib/ai-prompts";
import { groqChatCompletion } from "../../../src/lib/groq";
import { readGroqReply } from "../../../src/lib/groq-response";
import { CASES } from "./cases";
import { gradePersonalityReport } from "./checks";

const live =
  process.env.AI_EVAL_LIVE === "1" && Boolean(process.env.GROQ_API_KEY);

describe.skipIf(!live)("personality eval (live model)", () => {
  it.each(CASES)(
    "follows the prompt rules: $name",
    async ({ params }) => {
      const res = await groqChatCompletion(
        {
          max_tokens: 400,
          temperature: 0.8,
          messages: [
            { role: "user", content: personalityReportPrompt(params) },
          ],
        },
        { signal: AbortSignal.timeout(30_000) }
      );
      expect(res.ok).toBe(true);
      const { content, truncated } = readGroqReply(
        await res.json(),
        "personality-eval"
      );
      expect(truncated).toBe(false);
      expect(gradePersonalityReport(content, params), content).toEqual([]);
    },
    100_000
  );
});
