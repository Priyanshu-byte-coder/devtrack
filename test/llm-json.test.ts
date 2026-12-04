import { describe, expect, it } from "vitest";
import {
  balancedJsonBlocks,
  parseLlmJson,
  stripTrailingCommas,
} from "@/lib/llm-json";

describe("parseLlmJson", () => {
  it("parses clean JSON", () => {
    expect(parseLlmJson('{"a": 1, "b": [true, null]}')).toEqual({
      a: 1,
      b: [true, null],
    });
  });

  it("returns already-parsed objects that match the expected shape", () => {
    const obj = { ok: true };
    expect(parseLlmJson(obj, { expect: "object" })).toBe(obj);
    expect(parseLlmJson([1], { expect: "object" })).toBeNull();
  });

  it("unwraps a fenced block that follows a preamble", () => {
    // The old personality/tutor parsers stripped the fence markers but kept
    // the preamble, so JSON.parse failed and users got the fallback.
    const raw =
      'Here is your report:\n```json\n{"archetype": "The Night Owl"}\n```';
    expect(parseLlmJson(raw, { expect: "object" })).toEqual({
      archetype: "The Night Owl",
    });
  });

  it("unwraps fences without a language tag", () => {
    expect(parseLlmJson("```\n[1, 2]\n```", { expect: "array" })).toEqual([
      1, 2,
    ]);
  });

  it("extracts JSON surrounded by prose", () => {
    const raw = 'Sure! {"tagline": "Ships at 2am"} Hope this helps.';
    expect(parseLlmJson(raw)).toEqual({ tagline: "Ships at 2am" });
  });

  it("ignores brackets in a trailing note (lastIndexOf regression)", () => {
    const raw =
      '[{"text": "Built X"}]\n\nNote: I avoided [buzzwords] and {placeholders}.';
    // What the previous CV parser did: slice from the first "[" to the last "]".
    const greedy = raw.slice(raw.indexOf("["), raw.lastIndexOf("]") + 1);
    expect(() => JSON.parse(greedy)).toThrow();

    expect(parseLlmJson(raw, { expect: "array" })).toEqual([
      { text: "Built X" },
    ]);
  });

  it("ignores brackets and escaped quotes inside strings", () => {
    const raw =
      'Result: {"tip": "Use {curly} and [square] \\"quotes\\" }", "n": 1} end';
    expect(parseLlmJson(raw)).toEqual({
      tip: 'Use {curly} and [square] "quotes" }',
      n: 1,
    });
  });

  it("repairs trailing commas", () => {
    expect(parseLlmJson('{"items": ["x", "y",], "level": "low",}')).toEqual({
      items: ["x", "y"],
      level: "low",
    });
  });

  it("skips blocks of the wrong shape", () => {
    expect(
      parseLlmJson('[1] Analysis follows: {"ok": true}', { expect: "object" })
    ).toEqual({ ok: true });
    expect(
      parseLlmJson('See {"meta": 1} then [{"id": 2}]', { expect: "array" })
    ).toEqual([{ id: 2 }]);
  });

  it("returns null for primitives, empty input and non-strings", () => {
    expect(parseLlmJson('"just a string"')).toBeNull();
    expect(parseLlmJson("42")).toBeNull();
    expect(parseLlmJson("")).toBeNull();
    expect(parseLlmJson("   ")).toBeNull();
    expect(parseLlmJson(undefined)).toBeNull();
    expect(parseLlmJson(null)).toBeNull();
  });

  it("returns null for truncated output (max_tokens hit)", () => {
    const truncated =
      '{"archetype": "The Sprinter", "strengths": ["Fast", "Focu';
    expect(parseLlmJson(truncated)).toBeNull();
  });

  it("returns null for plain-text error messages", () => {
    expect(
      parseLlmJson("AI insights unavailable — GROQ_API_KEY not configured.")
    ).toBeNull();
  });
});

describe("stripTrailingCommas", () => {
  it("leaves commas inside strings alone", () => {
    expect(stripTrailingCommas('{"s": "a,}", "t": [1,],}')).toBe(
      '{"s": "a,}", "t": [1]}'
    );
  });
});

describe("balancedJsonBlocks", () => {
  it("skips mismatched and unterminated blocks", () => {
    expect([...balancedJsonBlocks('{ ] then {"ok": 1}')]).toContain(
      '{"ok": 1}'
    );
    expect([...balancedJsonBlocks('{"a": [1, 2')]).toEqual([]);
  });
});
