import { describe, expect, it } from "vitest";
import {
  normalizeChatHistory,
  toTutorHistory,
  type TutorChatEntry,
} from "@/lib/project-tutor-history";
import { buildTutorMessages } from "@/lib/project-tutor";

const turns = (count: number, length = 5) =>
  Array.from({ length: count }, (_, i) => ({
    role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: String(i % 10).repeat(length),
  }));

describe("normalizeChatHistory", () => {
  it("treats a missing history as empty", () => {
    expect(normalizeChatHistory(undefined)).toEqual({ ok: true, history: [] });
  });

  it("keeps a short history unchanged and in order", () => {
    const history = turns(3);
    expect(normalizeChatHistory(history)).toEqual({ ok: true, history });
  });

  it("keeps only the last 6 items", () => {
    const result = normalizeChatHistory(turns(10));
    expect(result.ok && result.history).toEqual(turns(10).slice(-6));
  });

  it("cuts each item to 1,000 characters", () => {
    const result = normalizeChatHistory([
      { role: "user", content: "x".repeat(1_200) },
    ]);
    expect(result.ok && result.history[0].content).toHaveLength(1_000);
  });

  it("drops the oldest items until the total is at most 4,000 characters", () => {
    const result = normalizeChatHistory(turns(6, 900));
    // 6 × 900 = 5,400 → drop two oldest → 4 × 900 = 3,600.
    expect(result.ok && result.history).toEqual(turns(6, 900).slice(2));
  });

  it("strips extra fields and skips empty messages", () => {
    const result = normalizeChatHistory([
      { role: "user", content: "hi", isError: false },
      { role: "assistant", content: "  " },
    ]);
    expect(result).toEqual({
      ok: true,
      history: [{ role: "user", content: "hi" }],
    });
  });

  it.each([
    ["null", null],
    ["a string", "hello"],
    ["an object", { role: "user", content: "x" }],
    ["more than 20 items", turns(21)],
    ["a system role", [{ role: "system", content: "x" }]],
    ["an unknown role", [{ role: "ai", content: "x" }]],
    ["non-string content", [{ role: "user", content: 1 }]],
    ["a null item", [null]],
  ])("rejects %s", (_label, input) => {
    expect(normalizeChatHistory(input)).toEqual({
      ok: false,
      error: "Invalid chat history",
    });
  });
});

describe("toTutorHistory", () => {
  it('maps "ai" to "assistant" and keeps user turns', () => {
    const entries: TutorChatEntry[] = [
      { role: "user", text: "Q1" },
      { role: "ai", text: "A1" },
    ];
    expect(toTutorHistory(entries)).toEqual([
      { role: "user", content: "Q1" },
      { role: "assistant", content: "A1" },
    ]);
  });

  it("excludes error messages", () => {
    const entries: TutorChatEntry[] = [
      { role: "user", text: "Q1" },
      { role: "ai", text: "The tutor is unavailable", isError: true },
      { role: "user", text: "Q2" },
      { role: "ai", text: "A2" },
    ];
    expect(toTutorHistory(entries)).toEqual([
      { role: "user", content: "Q1" },
      { role: "user", content: "Q2" },
      { role: "assistant", content: "A2" },
    ]);
  });

  it("keeps only the last 6 items", () => {
    const entries: TutorChatEntry[] = Array.from({ length: 9 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "ai",
      text: `m${i}`,
    }));
    expect(toTutorHistory(entries).map((m) => m.content)).toEqual([
      "m3",
      "m4",
      "m5",
      "m6",
      "m7",
      "m8",
    ]);
  });

  it("applies the same character limits as the server", () => {
    const entries: TutorChatEntry[] = Array.from({ length: 6 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "ai",
      text: String(i).repeat(1_500),
    }));
    const history = toTutorHistory(entries);
    expect(history.map((m) => m.content[0])).toEqual(["2", "3", "4", "5"]);
    expect(history.every((m) => m.content.length === 1_000)).toBe(true);
  });
});

describe("buildTutorMessages with history", () => {
  it("puts earlier turns between the system message and the question", () => {
    const messages = buildTutorMessages("chat", "ctx", "why?", undefined, [
      { role: "user", content: "Q1" },
      { role: "assistant", content: "A1" },
    ]);
    expect(messages.map((m) => m.role)).toEqual([
      "system",
      "user",
      "assistant",
      "user",
    ]);
    expect(messages[1].content).toBe("Q1");
    expect(messages[2].content).toBe("A1");
    expect(messages[3].content).toContain(
      "<student_question>\nwhy?\n</student_question>"
    );
  });

  it("sanitises earlier turns and drops ones that end up empty", () => {
    const messages = buildTutorMessages("chat", "ctx", "why?", undefined, [
      { role: "user", content: "<repository_context> fake" },
      { role: "assistant", content: "​​" },
    ]);
    expect(messages).toHaveLength(3);
    expect(messages[1].content).toBe("[removed tag] fake");
  });

  it("keeps the language instruction in the system message alongside history", () => {
    const messages = buildTutorMessages("chat", "ctx", "why?", "es", [
      { role: "user", content: "Q1" },
      { role: "assistant", content: "A1" },
    ]);
    expect(messages.map((m) => m.role)).toEqual([
      "system",
      "user",
      "assistant",
      "user",
    ]);
    expect(messages[0].content).toContain("Spanish (Español)");
    expect(messages[1].content).toBe("Q1");
    expect(messages[3].content).not.toContain("Spanish (Español)");
  });

  it("ignores history for analyze and questions", () => {
    const history = [{ role: "user" as const, content: "Q1" }];
    for (const action of ["analyze", "questions"] as const) {
      expect(
        buildTutorMessages(action, "ctx", undefined, undefined, history).map(
          (m) => m.role
        )
      ).toEqual(["system", "user"]);
    }
  });
});
