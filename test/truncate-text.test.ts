import { describe, expect, it } from "vitest";
import { truncateWithEllipsis } from "../src/lib/truncate-text";

/** A high or low surrogate that is not part of a pair. */
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("truncateWithEllipsis", () => {
  it("returns text that already fits unchanged", () => {
    expect(truncateWithEllipsis("short", 10)).toBe("short");
  });

  it("counts characters, so text that only looks long fits", () => {
    expect(truncateWithEllipsis("😀😀", 2)).toBe("😀😀");
  });

  it("cuts to the limit and marks the cut", () => {
    expect(truncateWithEllipsis("abcdef", 5)).toBe("ab...");
  });

  it("drops trailing whitespace before the ellipsis", () => {
    expect(truncateWithEllipsis("ab   cdef", 5)).toBe("ab...");
  });

  it("never splits an emoji that straddles the limit", () => {
    const text = `${"a".repeat(116)}😀tail`;
    const result = truncateWithEllipsis(text, 120);
    expect(result).not.toMatch(LONE_SURROGATE);
    expect(result).toBe(`${"a".repeat(116)}😀...`);
  });

  it("keeps decomposed accents intact", () => {
    expect(truncateWithEllipsis("Cafe\u0301 details", 7)).toBe("Caf...");
    expect(truncateWithEllipsis("Cafe\u0301 details", 8)).toBe("Cafe\u0301...");
  });

  it("does not split a joined emoji", () => {
    expect(truncateWithEllipsis("ab👩‍💻tail", 7)).toBe("ab...");
  });

  it("counts custom ellipsis characters as code points", () => {
    expect(truncateWithEllipsis("abcdef", 3, "🔹")).toBe("ab🔹");
  });

  it("returns only the ellipsis when the limit is shorter than it", () => {
    expect(truncateWithEllipsis("😀😀😀", 2)).toBe("...");
  });
});
