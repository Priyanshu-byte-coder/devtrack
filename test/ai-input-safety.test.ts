import { describe, it, expect } from "vitest";
import {
  sanitizePromptValue,
  MAX_PROMPT_FIELD_LENGTH,
} from "@/lib/ai-input-safety";

describe("sanitizePromptValue", () => {
  it("strips control characters including newlines and tabs", () => {
    expect(sanitizePromptValue("line1\nline2\tend")).toBe("line1 line2 end");
    expect(sanitizePromptValue("a\r\nb")).toBe("a b");
    expect(sanitizePromptValue("nul\u0000here")).toBe("nul here");
  });

  it("collapses runs of whitespace and trims", () => {
    expect(sanitizePromptValue("  a   b  ")).toBe("a b");
  });

  it("truncates to the max length", () => {
    const long = "a".repeat(500);
    expect(sanitizePromptValue(long).length).toBe(MAX_PROMPT_FIELD_LENGTH);
    expect(sanitizePromptValue(long, 10).length).toBe(10);
  });

  it("coerces non-string and nullish input", () => {
    expect(sanitizePromptValue(null)).toBe("");
    expect(sanitizePromptValue(undefined)).toBe("");
    expect(sanitizePromptValue(42)).toBe("42");
  });

  it("preserves ordinary unicode content", () => {
    expect(sanitizePromptValue("café ☕ 日本語")).toBe("café ☕ 日本語");
  });
});
