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
});
