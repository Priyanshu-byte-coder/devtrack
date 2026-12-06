// @vitest-environment node
import { describe, expect, it } from "vitest";
import { groqChatCompletion } from "../../../src/lib/groq";
import { readGroqReply } from "../../../src/lib/groq-response";
import { buildPromptForCase, PERSONALITY_CASES } from "./cases";
import { gradeRawPersonalityReply } from "./checks";

// Calls the real model and costs quota/money, so it only runs when opted in.
const live =
  process.env.AI_EVAL_LIVE === "1" && Boolean(process.env.GROQ_API_KEY);

describe.skipIf(!live)("personality report eval (live model)", () => {
  it.each(PERSONALITY_CASES)(
    "follows the prompt rules: $name",
    async (evalCase) => {
      const res = await groqChatCompletion(
        {
          max_tokens: 400,
          temperature: 0.8,
          messages: [{ role: "user", content: buildPromptForCase(evalCase) }],
        },
        { signal: AbortSignal.timeout(30_000) }
      );

      expect(res.ok).toBe(true);
      const { content, truncated } = readGroqReply(
        await res.json(),
        "personality-eval"
      );
      expect(truncated).toBe(false);
      expect(
        gradeRawPersonalityReply(content, evalCase.promptParams),
        content
      ).toEqual([]);
    },
    100_000
  );
});
