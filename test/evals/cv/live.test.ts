// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildResumePrompts } from "../../../src/lib/cv/cv-prompts";
import { readGroqReply } from "../../../src/lib/groq-response";
import { CV_EVAL_CASES } from "./cases";
import { gradeRawResumeReplies, gradeResumeContent } from "./checks";

// Each real reply, keyed by its prompt, recorded on its way into the
// generator. One run then grades both what the model wrote and what the
// resume kept, with the production prompts, token limit and timeout.
const replies = vi.hoisted(() => new Map<string, unknown>());

vi.mock("../../../src/lib/groq", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../src/lib/groq")>();
  return {
    ...actual,
    groqChatCompletion: async (
      ...args: Parameters<typeof actual.groqChatCompletion>
    ) => {
      const res = await actual.groqChatCompletion(...args);
      if (res.ok) {
        replies.set(args[0].messages[0].content, await res.clone().json());
      }
      return res;
    },
  };
});

import { generateResumeContent } from "../../../src/lib/cv/cv-ai-generator";

// Calls the real model and costs quota, so it only runs when asked for.
const live =
  process.env.AI_EVAL_LIVE === "1" && Boolean(process.env.GROQ_API_KEY);

describe.skipIf(!live)("cv resume eval (live model)", () => {
  beforeEach(() => {
    replies.clear();
  });

  it.each(CV_EVAL_CASES)(
    "follows the prompt rules: $name",
    async ({ classification, role }) => {
      const prompts = buildResumePrompts(classification, role);
      const content = await generateResumeContent(
        classification,
        role,
        prompts
      );

      const sections = {
        bulletPoints: prompts.bulletPoints,
        projectDescriptions: prompts.projectDescriptions,
        professionalSummary: prompts.professionalSummary,
        skillSummary: prompts.skillSummary,
      };
      const unanswered: string[] = [];
      const truncated: string[] = [];
      const raw = Object.fromEntries(
        Object.entries(sections).map(([section, prompt]) => {
          const body = replies.get(prompt);
          if (body === undefined) {
            unanswered.push(section);
            return [section, ""];
          }
          const reply = readGroqReply(body, "cv-eval");
          if (reply.truncated) truncated.push(section);
          return [section, reply.content];
        })
      ) as Record<keyof typeof sections, string>;
      const models = [...replies.values()].map(
        (body) => (body as { model?: string }).model ?? "unknown"
      );

      expect(
        {
          unanswered,
          truncated,
          // A missing reply is already reported; grading "" would only repeat it.
          rawFailures:
            unanswered.length > 0
              ? []
              : gradeRawResumeReplies(raw, classification, role),
          source: content.source,
          finalFailures: gradeResumeContent(content, classification),
        },
        JSON.stringify({ models, raw }, null, 2)
      ).toEqual({
        unanswered: [],
        truncated: [],
        rawFailures: [],
        source: "ai",
        finalFailures: [],
      });
    },
    100_000
  );
});
