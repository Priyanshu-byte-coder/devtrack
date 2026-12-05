import { describe, expect, it } from "vitest";
import { LANGUAGE_COLORS, languageColor } from "../src/lib/language-colors";

describe("languageColor", () => {
  it("returns the mapped colour for a known language", () => {
    expect(languageColor("TypeScript")).toBe(LANGUAGE_COLORS.TypeScript);
    expect(languageColor("C++")).toBe("#f34b7d");
  });

  it("returns the grey fallback for an unknown language", () => {
    expect(languageColor("Brainfuck")).toBe("#8b949e");
  });

  it("returns the grey fallback for null, undefined and empty names", () => {
    expect(languageColor(null)).toBe("#8b949e");
    expect(languageColor(undefined)).toBe("#8b949e");
    expect(languageColor("")).toBe("#8b949e");
  });

  it("does not resolve Object.prototype keys to non-string values", () => {
    for (const name of ["constructor", "toString", "hasOwnProperty", "__proto__"]) {
      expect(languageColor(name)).toBe("#8b949e");
    }
  });

  it("only maps to valid hex colours", () => {
    for (const color of Object.values(LANGUAGE_COLORS)) {
      expect(color).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });
});
