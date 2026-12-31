// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildRepoContext,
  buildRepoSpecificFallbackQuestions,
  buildTutorMessages,
  parseInterviewQuestionsStrict,
} from "../../../src/lib/project-tutor";
import { PROJECT_TUTOR_CASES } from "./cases";
import { gradeTutorQuestions } from "./checks";

describe("project tutor pipeline (offline)", () => {
  it.each(PROJECT_TUTOR_CASES)(
    "builds sanitized context, isolated messages, and repo-specific fallback for: $name",
    async ({ repo, question }) => {
      const context = buildRepoContext(repo);

      expect(context).toContain(`Project: ${repo.name}`);
      expect(context).not.toMatch(
        /<\/?\s*(?:repository_context|student_question)/i
      );

      if (repo.fileTree && repo.fileTree.length > 0) {
        expect(context).toContain("Repository structure:");
      } else {
        expect(context).not.toContain("Repository structure:");
      }

      if (repo.keyFiles && repo.keyFiles.length > 0) {
        expect(context).toContain("Key files:");
      } else {
        expect(context).not.toContain("Key files:");
      }

      const [analyzeSys, analyzeUser] = buildTutorMessages("analyze", context);
      expect(analyzeSys.role).toBe("system");
      expect(analyzeUser.role).toBe("user");
      expect(analyzeUser.content.startsWith("<repository_context>\n")).toBe(
        true
      );
      expect(analyzeUser.content.endsWith("\n</repository_context>")).toBe(
        true
      );

      const [chatSys, chatUser] = buildTutorMessages("chat", context, question);
      expect(chatSys.role).toBe("system");
      expect(chatUser.content).toContain("<student_question>");
      expect(chatUser.content.match(/<\/repository_context>/g)).toHaveLength(1);
      expect(chatUser.content.match(/<\/student_question>/g)).toHaveLength(1);

      const fallback = await buildRepoSpecificFallbackQuestions(
        repo.name,
        repo.languages,
        repo.keyFiles?.[0]?.path
      );
      expect(gradeTutorQuestions(JSON.stringify(fallback), repo)).toEqual([]);
    }
  );

  it("strictly rejects partial or fenced-invalid JSON so broken replies fall back cleanly", () => {
    expect(
      parseInterviewQuestionsStrict(
        '{"easy":["One?"],"medium":["Two?"],"advanced":["Three?"]}'
      )
    ).toBeNull();
    expect(
      parseInterviewQuestionsStrict(
        '{"easy":["Q1","Q2","Q3"],"medium":["Q4","Q5","Q6"],"advanced":["Q7","Q8","Q1"]}'
      )
    ).toBeNull();
    expect(parseInterviewQuestionsStrict("not json at all")).toBeNull();
  });
});
