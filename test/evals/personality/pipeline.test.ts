// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPromptForCase, PERSONALITY_CASES } from "./cases";

const groqChatCompletion = vi.hoisted(() => vi.fn());

vi.mock("../../../src/lib/groq", () => ({
  groqChatCompletion,
}));

import { readGroqReply } from "../../../src/lib/groq-response";
import { parsePersonalityAiReport } from "../../../src/lib/personality-ai-report";

function groqResponse(content: string, finishReason = "stop") {
  return new Response(
    JSON.stringify({
      choices: [{ finish_reason: finishReason, message: { content } }],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

describe("personality report pipeline (offline)", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    groqChatCompletion.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(PERSONALITY_CASES)(
    "embeds computed dimensions and exact metrics in prompt: $name",
    (evalCase) => {
      const prompt = buildPromptForCase(evalCase);
      const { promptParams } = evalCase;

      expect(prompt).toContain(`Working style: ${promptParams.workingStyle}`);
      expect(prompt).toContain(`Commit pattern: ${promptParams.commitPattern}`);
      expect(prompt).toContain(
        `Collaboration style: ${promptParams.collaborationStyle}`
      );
      expect(prompt).toContain(
        `Perfectionism score: ${promptParams.perfectionismScore}/100`
      );
      expect(prompt).toContain(
        `Total commits (90d): ${promptParams.totalCommits}`
      );
      expect(prompt).toContain(`Top repository: ${promptParams.topRepoName}`);

      if (promptParams.medianMergeTimeDays === null) {
        expect(prompt).toContain("no PRs merged in the last 30 days");
        expect(prompt).not.toContain("0.0 days");
      } else {
        expect(prompt).toContain(
          `median merge time (30d): ${promptParams.medianMergeTimeDays.toFixed(1)} days`
        );
      }
    }
  );

  it("parses valid JSON returned via groqChatCompletion and readGroqReply", async () => {
    const valid = {
      archetype: "The Midnight Architect",
      tagline: "Ships clean code after dark.",
      description:
        "You code late into the night across devtrack. Keep up your 5-day streak.",
      strengths: ["Deep focus", "Fast PRs", "Consistent delivery"],
      funFact: "60% of your commits land after 9pm.",
    };
    groqChatCompletion.mockResolvedValue(groqResponse(JSON.stringify(valid)));

    const res = await groqChatCompletion({
      messages: [
        { role: "user", content: buildPromptForCase(PERSONALITY_CASES[0]) },
      ],
    });
    const { content, truncated } = readGroqReply(
      await res.json(),
      "personality"
    );

    expect(truncated).toBe(false);
    expect(parsePersonalityAiReport(content)).toEqual(valid);
  });

  it("flags replies truncated at max_tokens so cut-off JSON is rejected", async () => {
    groqChatCompletion.mockResolvedValue(
      groqResponse('{"archetype": "The Midnight', "length")
    );

    const res = await groqChatCompletion({
      messages: [
        { role: "user", content: buildPromptForCase(PERSONALITY_CASES[0]) },
      ],
    });
    const { content, truncated } = readGroqReply(
      await res.json(),
      "personality"
    );

    expect(truncated).toBe(true);
    expect(parsePersonalityAiReport(content)).toBeNull();
  });

  it("recovers JSON when wrapped in fences or brief commentary", async () => {
    const wrapped =
      'Here is the report:\n```json\n{"archetype":"The Dawn Raider","tagline":"Early momentum.","description":"You ship early. Keep going.","strengths":["Early starts","Clean PRs"],"funFact":"Morning commits lead the way."}\n```';
    groqChatCompletion.mockResolvedValue(groqResponse(wrapped));

    const res = await groqChatCompletion({
      messages: [
        { role: "user", content: buildPromptForCase(PERSONALITY_CASES[1]) },
      ],
    });
    const { content } = readGroqReply(await res.json(), "personality");
    expect(parsePersonalityAiReport(content)?.archetype).toBe(
      "The Dawn Raider"
    );
  });

  it.each([
    ["blank text", "   \n  "],
    [
      "missing archetype",
      '{"tagline":"t","description":"d","strengths":["a"],"funFact":"f"}',
    ],
    [
      "empty strengths array",
      '{"archetype":"The Builder","tagline":"t","description":"d","strengths":[],"funFact":"f"}',
    ],
    ["non-JSON prose", "Sorry, I cannot generate a report right now."],
  ])("returns null for unusable reply: %s", (_label, body) => {
    expect(parsePersonalityAiReport(body)).toBeNull();
  });
});
