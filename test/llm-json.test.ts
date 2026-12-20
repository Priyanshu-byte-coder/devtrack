import { describe, expect, it } from "vitest";
import { extractJson } from "@/lib/llm-json";

// Each case is a reply shape we have seen chat models return when they were
// asked for "ONLY valid JSON".
describe("extractJson", () => {
  it("parses a bare JSON object", () => {
    expect(extractJson('{"a": 1}')).toEqual({ a: 1 });
  });

  it("parses JSON wrapped in a ```json fence", () => {
    expect(extractJson('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  });

  it("parses JSON after a conversational preamble", () => {
    expect(
      extractJson('Sure! Here is your report:\n\n{"archetype": "The Owl"}')
    ).toEqual({ archetype: "The Owl" });
  });

  it("ignores trailing commentary that contains braces", () => {
    expect(
      extractJson('{"a": 1}\n\nHope this helps! Tweak the {tone} if needed.')
    ).toEqual({ a: 1 });
  });

  it("is not confused by braces and brackets inside string values", () => {
    expect(
      extractJson('Result: {"funFact": "You type } and ] a lot", "n": [1]}')
    ).toEqual({ funFact: "You type } and ] a lot", n: [1] });
  });

  it("handles escaped quotes inside strings", () => {
    expect(extractJson('{"q": "say \\"hi\\" {now}"}')).toEqual({
      q: 'say "hi" {now}',
    });
  });

  it("returns a top-level array when the reply is an array", () => {
    expect(extractJson('Here you go: ["a", "b"]')).toEqual(["a", "b"]);
  });

  it("skips a malformed candidate and returns the next valid one", () => {
    expect(extractJson('{oops} then {"ok": true}')).toEqual({ ok: true });
  });

  it("returns null when the reply has no JSON", () => {
    expect(extractJson("I can't help with that.")).toBeNull();
  });

  it("returns null for JSON truncated by max_tokens", () => {
    expect(
      extractJson('{"archetype": "The Owl", "tagline": "Codes at')
    ).toBeNull();
  });

  describe("when the caller names the shape it needs", () => {
    it("skips a parseable array that comes before the object", () => {
      expect(
        extractJson('Based on your data [1], here is the report: {"a": 1}', {
          expect: "object",
        })
      ).toEqual({ a: 1 });
      expect(
        extractJson('Scores: [80, 90] -> {"summary": "x"}', {
          expect: "object",
        })
      ).toEqual({ summary: "x" });
    });

    it("skips a parseable object that comes before the array", () => {
      expect(
        extractJson('Using {} as the base: ["a", "b"]', { expect: "array" })
      ).toEqual(["a", "b"]);
    });

    it("applies the shape to a reply that is JSON as a whole", () => {
      expect(extractJson("[1, 2]", { expect: "object" })).toBeNull();
      expect(extractJson('{"a": 1}', { expect: "array" })).toBeNull();
    });

    it("returns null when no value of that shape exists", () => {
      expect(
        extractJson("Only a list here: [1, 2, 3]", { expect: "object" })
      ).toBeNull();
    });

    it("skips nested objects inside a rejected array", () => {
      expect(
        extractJson('Example: [{"a":1}]. Actual report: {"summary":"ok"}', {
          expect: "object",
        })
      ).toEqual({ summary: "ok" });
    });

    it("skips nested arrays inside a rejected object", () => {
      expect(
        extractJson('Example: {"numbers":[1,2]}. Actual answer: ["right"]', {
          expect: "array",
        })
      ).toEqual(["right"]);
    });

    it("rejects a whole array even if an inner object matches", () => {
      expect(extractJson('[{"a":1}]', { expect: "object" })).toBeNull();
    });

    it("rejects a whole object even if an inner array matches", () => {
      expect(extractJson('{"numbers":[1,2]}', { expect: "array" })).toBeNull();
    });

    it("skips nested values inside a fenced wrong-shape reply", () => {
      expect(
        extractJson('```json\n[{"a":1}]\n```', { expect: "object" })
      ).toBeNull();
    });

    it("still recovers the next candidate after malformed JSON", () => {
      expect(
        extractJson('{oops} then {"ok": true}', { expect: "object" })
      ).toEqual({ ok: true });
    });

    it("keeps the outer value when it already has the requested shape", () => {
      expect(
        extractJson('{"n": [1], "o": {"b": 2}}', { expect: "object" })
      ).toEqual({ n: [1], o: { b: 2 } });
    });
  });

  it("keeps code fences that appear inside string values", () => {
    expect(
      extractJson('{"tip": "Wrap code in ```ts fences in your README"}')
    ).toEqual({ tip: "Wrap code in ```ts fences in your README" });
  });

  it("keeps fences inside strings when the reply is itself fenced", () => {
    const raw =
      '```json\n{"steps": ["Run ```bash\\nnpm test\\n``` first"]}\n```';
    expect(extractJson(raw)).toEqual({
      steps: ["Run ```bash\nnpm test\n``` first"],
    });
  });
});
