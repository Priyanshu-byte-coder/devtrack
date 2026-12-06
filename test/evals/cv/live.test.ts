// @vitest-environment node
import { describe, expect, it } from "vitest";
import { generateResumeContent } from "../../../src/lib/cv/cv-ai-generator";
import { CV_CASES } from "./cases";
import { gradeResumeContent } from "./checks";

// Calls the real model and costs quota, so it only runs when asked for.
const live =
  process.env.AI_EVAL_LIVE === "1" && Boolean(process.env.GROQ_API_KEY);

describe.skipIf(!live)("cv resume generator eval (live model)", () => {
  it.each(CV_CASES)(
    "follows prompt and grounding rules: $name",
    async ({ role, classification }) => {
      const content = await generateResumeContent(classification, role);

      expect(gradeResumeContent(content, classification)).toEqual([]);
    },
    100_000
  );
});
