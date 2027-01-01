// @vitest-environment node
import { describe, expect, it } from "vitest";
import { groqChatCompletion } from "../../../src/lib/groq";
import { readGroqReply, readGroqText } from "../../../src/lib/groq-response";
import {
  buildRepoContext,
  buildTutorMessages,
} from "../../../src/lib/project-tutor";
import { PROJECT_TUTOR_CASES } from "./cases";
import {
  gradeTutorAnalysis,
  gradeTutorChat,
  gradeTutorQuestions,
} from "./checks";

// Calls the real model and costs quota, so it only runs when asked for.
const live =
  process.env.AI_EVAL_LIVE === "1" && Boolean(process.env.GROQ_API_KEY);

describe.skipIf(!live)("project tutor eval (live model)", () => {
  it.each(PROJECT_TUTOR_CASES)(
    "follows prompt and grounding rules: $name",
    async ({ repo, question }) => {
      const context = buildRepoContext(repo);

      const [analysisRes, questionsRes, chatRes] = await Promise.all([
        groqChatCompletion(
          {
            messages: buildTutorMessages("analyze", context),
            max_tokens: 1024,
            temperature: 0.7,
          },
          { feature: "project_tutor", signal: AbortSignal.timeout(30_000) }
        ),
        groqChatCompletion(
          {
            messages: buildTutorMessages("questions", context),
            max_tokens: 700,
            temperature: 0.7,
          },
          { feature: "project_tutor", signal: AbortSignal.timeout(30_000) }
        ),
        groqChatCompletion(
          {
            messages: buildTutorMessages("chat", context, question),
            max_tokens: 400,
            temperature: 0.7,
          },
          { feature: "project_tutor", signal: AbortSignal.timeout(30_000) }
        ),
      ]);

      expect(analysisRes.ok).toBe(true);
      const analysis = readGroqText(
        await analysisRes.json(),
        "project-tutor-analyze-eval"
      );
      expect(gradeTutorAnalysis(analysis, repo), analysis).toEqual([]);

      expect(questionsRes.ok).toBe(true);
      const questionsReply = readGroqReply(
        await questionsRes.json(),
        "project-tutor-questions-eval"
      );
      expect(questionsReply.truncated).toBe(false);
      expect(
        gradeTutorQuestions(questionsReply.content, repo),
        questionsReply.content
      ).toEqual([]);

      expect(chatRes.ok).toBe(true);
      const chat = readGroqText(
        await chatRes.json(),
        "project-tutor-chat-eval"
      );
      expect(gradeTutorChat(chat), chat).toEqual([]);
    },
    100_000
  );
});
