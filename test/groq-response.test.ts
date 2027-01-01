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

  it.each(["9 a.m.", "**9 a.m.**", "_9 a.m._", "`9 a.m.`", "~~9 a.m.~~"])(
    "drops an unfinished sentence containing %s",
    (time) => {
      expect(
        readGroqText(
          completion(
            `Activity rose. The ${time} spike was driven by`,
            "length"
          ),
          "test"
        )
      ).toBe("Activity rose.");
    }
  );

  it.each(["**9 a.m.**", "_9 a.m._", "`9 a.m.`", "~~9 a.m.~~"])(
    "keeps a genuine sentence ending with %s",
    (time) => {
      expect(
        readGroqText(
          completion(`Activity peaks at ${time} Try reviewing your`, "length"),
          "test"
        )
      ).toBe(`Activity peaks at ${time}`);
    }
  );

  it("returns an empty string when a cut-off reply has no complete sentence", () => {
    expect(readGroqText(completion("", "length"), "test")).toBe("");
    expect(
      readGroqText(completion('{"easy": ["What is', "length"), "test")
    ).toBe("");
  });
});

describe("keepCompleteSentences", () => {
  it("keeps a sentence that ends inside bold Markdown", () => {
    expect(
      keepCompleteSentences("**Your streak is strong.** Keep going and")
    ).toBe("**Your streak is strong.**");
  });

  it("keeps a sentence that ends inside italic Markdown", () => {
    expect(
      keepCompleteSentences("_Your streak is strong._ Keep going and")
    ).toBe("_Your streak is strong._");
  });

  it("keeps a sentence that ends inside inline code", () => {
    expect(
      keepCompleteSentences("`Your streak is strong.` Keep going and")
    ).toBe("`Your streak is strong.`");
  });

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

  describe("abbreviations and ellipsis", () => {
    it("does not treat common abbreviation periods as sentence ends", () => {
      // Issue #4844 exact example
      expect(
        keepCompleteSentences(
          "You made 42 commits this week. Focus on frameworks e.g. React and"
        )
      ).toBe("You made 42 commits this week.");
    });

    it("keeps a reply whose last complete sentence ends with an ellipsis character", () => {
      // Issue #4844 exact example
      expect(keepCompleteSentences("Great week… You also")).toBe("Great week…");
    });

    it("handles uppercase abbreviation variants", () => {
      expect(keepCompleteSentences("Use tools E.G. React and")).toBe("");
      expect(keepCompleteSentences("See the docs I.E. the README and")).toBe(
        ""
      );
      expect(keepCompleteSentences("Talk to Dr. Smith about")).toBe("");
    });

    it("does not treat an abbreviation at the very end as a complete sentence", () => {
      expect(keepCompleteSentences("Focus on frameworks e.g.")).toBe("");
      expect(keepCompleteSentences("Shipped a lot. Try e.g.")).toBe(
        "Shipped a lot."
      );
    });

    it('still treats "etc." as a sentence end', () => {
      expect(keepCompleteSentences("Use React, Vue, etc. Then pick one")).toBe(
        "Use React, Vue, etc."
      );
    });

    it("does not change normal sentences", () => {
      expect(keepCompleteSentences("One. Two. Three")).toBe("One. Two.");
      expect(keepCompleteSentences("All done.")).toBe("All done.");
    });

    it("keeps a real sentence after a title abbreviation", () => {
      expect(keepCompleteSentences("Thanks Mr. Smith. He shipped it")).toBe(
        "Thanks Mr. Smith."
      );
    });

    it.each([
      ["Compare React vs. Vue and", ""],
      ["Compare cf. the docs and", ""],
      ["It costs approx. five and", ""],
      ["Tools incl. React and", ""],
      ["Thanks Mrs. Smith and", ""],
      ["Thanks Ms. Smith and", ""],
    ])(
      "does not end a sentence at the abbreviation in %s",
      (input, expected) => {
        expect(keepCompleteSentences(input)).toBe(expected);
      }
    );

    it("still ends a sentence after a unit like ms, not the title Ms.", () => {
      expect(keepCompleteSentences("Latency was 120ms. Next")).toBe(
        "Latency was 120ms."
      );
    });

    it.each([
      ["You commit most at 9 a.m. on weekdays and you", ""],
      ["Your peak is 10 p.m. (local time) and the", ""],
      ["Most of your users are in the U.S. and the", ""],
      ["Ask Prof. Lee about", ""],
    ])(
      "does not end a sentence at the initialism or title in %s",
      (input, expected) => {
        expect(keepCompleteSentences(input)).toBe(expected);
      }
    );

    it("ends a sentence at an initialism when a new sentence follows", () => {
      expect(
        keepCompleteSentences(
          "Most of your users are in the U.S. The rest are in"
        )
      ).toBe("Most of your users are in the U.S.");
      expect(
        keepCompleteSentences("You code most at 9 a.m. Try moving reviews to")
      ).toBe("You code most at 9 a.m.");
    });

    it("keeps file names and versions that contain dots as sentence ends", () => {
      expect(keepCompleteSentences("Your top repo is foo.js. It has")).toBe(
        "Your top repo is foo.js."
      );
      expect(keepCompleteSentences("Ran tests on node v22.x. Then")).toBe(
        "Ran tests on node v22.x."
      );
    });

    it("keeps closing quotes after an ellipsis", () => {
      expect(keepCompleteSentences('He said "wait…" and')).toBe(
        'He said "wait…"'
      );
    });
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
