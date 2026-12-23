import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  keepCompleteSentences,
  readGroqReply,
  readGroqText,
} from "@/lib/groq-response";

const completion = (content: unknown, finish_reason: string | null) => ({
  choices: [{ message: { content }, finish_reason }],
});

// Real cut-off reply from openai/gpt-oss-120b at max_tokens: 300 (#4198).
const CUT_SUMMARY =
  "Great work keeping a 6-day streak while merging 23 PRs. " +
  "Your activity shows a clear upward trend, and the quick 1.6";

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

describe("readGroqReply", () => {
  it("returns a complete reply without warning", () => {
    expect(readGroqReply(completion("Done.", "stop"), "test")).toEqual({
      content: "Done.",
      truncated: false,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('flags finish_reason "length" as truncated and says which feature hit it', () => {
    expect(
      readGroqReply(completion("Half a", "length"), "personality")
    ).toEqual({ content: "Half a", truncated: true });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("personality reply was cut off at max_tokens")
    );
  });

  it("flags an empty reply when reasoning used the whole budget", () => {
    expect(readGroqReply(completion("", "length"), "test")).toEqual({
      content: "",
      truncated: true,
    });
  });

  it.each([
    { content: {} },
    { content: ["unexpected"] },
    { content: 123 },
    { content: true },
    { content: false },
  ])(
    "treats non-string content %j as empty while preserving truncation",
    ({ content }) => {
      for (const finishReason of ["stop", "length"]) {
        const data = completion(content, finishReason);
        expect(readGroqReply(data, "test")).toEqual({
          content: "",
          truncated: finishReason === "length",
        });
        expect(readGroqText(data, "test")).toBe("");
      }
    }
  );

  it.each([
    { choices: { 0: { message: { content: "Not an array" } } } },
    { choices: "invalid" },
    { choices: [null] },
    { choices: [42] },
    { choices: [[]] },
    { choices: [{ message: false }] },
    { choices: [{ message: [] }] },
  ])("rejects a malformed choices envelope %j", (data) => {
    expect(readGroqReply(data, "test")).toEqual({
      content: "",
      truncated: false,
    });
    expect(readGroqText(data, "test")).toBe("");
  });

  it("handles a missing or malformed body", () => {
    for (const data of [
      null,
      undefined,
      {},
      { choices: [] },
      completion(null, null),
    ]) {
      expect(readGroqReply(data, "test")).toEqual({
        content: "",
        truncated: false,
      });
    }
  });
});

describe("readGroqText", () => {
  it("returns a complete reply trimmed", () => {
    expect(readGroqText(completion("  All good.\n", "stop"), "test")).toBe(
      "All good."
    );
  });

  it("drops the unfinished sentence of a cut-off reply", () => {
    expect(readGroqText(completion(CUT_SUMMARY, "length"), "test")).toBe(
      "Great work keeping a 6-day streak while merging 23 PRs."
    );
  });

  it("returns an empty string when a cut-off reply has no complete sentence", () => {
    expect(readGroqText(completion("", "length"), "test")).toBe("");
    expect(
      readGroqText(completion('{"easy": ["What is', "length"), "test")
    ).toBe("");
  });
});

describe("keepCompleteSentences", () => {
  it("doesn't treat a decimal point as the end of a sentence", () => {
    expect(keepCompleteSentences("Average merge time is 1.6 days")).toBe("");
  });

  it("keeps closing quotes and brackets after the end mark", () => {
    expect(keepCompleteSentences('You said "ship it." Then you')).toBe(
      'You said "ship it."'
    );
    expect(keepCompleteSentences("Nice (really!) and then")).toBe(
      "Nice (really!)"
    );
  });

  it("keeps text that already ends with a complete sentence", () => {
    expect(keepCompleteSentences("One. Two? Three!")).toBe("One. Two? Three!");
  });

  it("recognizes Devanagari danda (। and ॥) as sentence boundaries", () => {
    expect(keepCompleteSentences("आपकी स्ट्रीक 6 दिन की है। इस हफ्ते आपने कई")).toBe(
      "आपकी स्ट्रीक 6 दिन की है।"
    );

    expect(keepCompleteSentences("पहला वाक्य। दूसरा वाक्य॥ अधूरा")).toBe(
      "पहला वाक्य। दूसरा वाक्य॥"
    );

    expect(keepCompleteSentences("औसत मर्ज समय 1.6 दिन है। इस हफ्ते आपने कई")).toBe(
      "औसत मर्ज समय 1.6 दिन है।"
    );

    expect(keepCompleteSentences('आपने कहा "कोड शिप करें।" फिर आपने')).toBe(
      'आपने कहा "कोड शिप करें।"'
    );

    expect(
      readGroqText(
        completion("आपकी स्ट्रीक 6 दिन की है। इस हफ्ते आपने कई", "length"),
        "mentor"
      )
    ).toBe("आपकी स्ट्रीक 6 दिन की है।");
  });

  describe("markdown replies", () => {
    it("keeps finished list items and sections of a cut-off reply", () => {
      const reply = [
        "## Project Summary",
        "DevTrack turns GitHub activity into stats. It uses Next.js.",
        "",
        "## Key Features",
        "- Contribution heatmap with filters",
        "- Pull request analytics",
        "",
        "## Tech Stack",
        "- **Next.js**: server rendering and API routes",
        "- **Tail",
      ].join("\n");
      expect(keepCompleteSentences(reply)).toBe(
        [
          "## Project Summary",
          "DevTrack turns GitHub activity into stats. It uses Next.js.",
          "",
          "## Key Features",
          "- Contribution heatmap with filters",
          "- Pull request analytics",
          "",
          "## Tech Stack",
          "- **Next.js**: server rendering and API routes",
        ].join("\n")
      );
    });

    it("keeps a cut-off list that has no full stops at all", () => {
      expect(
        keepCompleteSentences("- Write more tests\n- Review PRs weekly\n- Shi")
      ).toBe("- Write more tests\n- Review PRs weekly");
    });

    it("drops a heading or list marker that nothing follows", () => {
      expect(
        keepCompleteSentences("Done. Well done.\n\n## Next steps\n- ")
      ).toBe("Done. Well done.");
      expect(
        keepCompleteSentences(
          "Try these:\n1. Write tests\n2. Review PRs\n3. Shi"
        )
      ).toBe("Try these:\n1. Write tests\n2. Review PRs");
    });

    it("drops a code block that was cut off before it closed", () => {
      expect(
        keepCompleteSentences("Run the tests.\n\n```bash\npnpm test.\npnpm li")
      ).toBe("Run the tests.");
    });

    it.each(["    ", "\t"])(
      "drops an unclosed fence nested under a list item with %j indentation",
      (indent) => {
        const reply = [
          "- Install it:",
          indent + "```bash",
          indent + "npm install x.",
        ].join("\n");
        expect(keepCompleteSentences(reply)).toBe("- Install it:");
      }
    );

    it("keeps a code block that closed before the cut", () => {
      expect(
        keepCompleteSentences(
          "Run this:\n```bash\npnpm test\n```\n\nThen open the bro"
        )
      ).toBe("Run this:\n```bash\npnpm test\n```");
    });

    it("drops an unfinished tilde fence with sentence and list punctuation", () => {
      const reply = [
        "Try this.",
        "",
        "~~~ts",
        "const value = 1.",
        "- unfinished",
        "const next =",
      ].join("\n");
      expect(keepCompleteSentences(reply)).toBe("Try this.");
    });

    it.each(["```", "~~~"])(
      "keeps a %s fence closed on the final line",
      (fence) => {
        const reply = ["Run this:", fence + "sh", "pnpm test", fence].join(
          "\n"
        );
        expect(keepCompleteSentences(reply)).toBe(reply);
      }
    );

    it("requires matching fence characters and a long enough closing run", () => {
      const reply = [
        "Done.",
        "",
        "````md",
        "~~~",
        "```",
        "```` trailing",
        "Still code.",
      ].join("\n");
      expect(keepCompleteSentences(reply)).toBe("Done.");
      expect(keepCompleteSentences(reply + "\n`````")).toBe(reply + "\n`````");
    });

    it("retains a closed CRLF block but trims a following incomplete block", () => {
      const complete = ["Run this:", "  ~~~sh", "pnpm test", "  ~~~~"].join(
        "\r\n"
      );
      expect(
        keepCompleteSentences(complete + "\r\n\r\n```ts\r\nHalf a line.")
      ).toBe(complete);
    });

    it("doesn't end a sentence at a plain line break", () => {
      expect(
        keepCompleteSentences("You merged five PRs\nthis week and then")
      ).toBe("");
    });
  });
});
