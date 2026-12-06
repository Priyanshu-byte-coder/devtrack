import { describe, expect, it } from "vitest";
import { escapeRegExp } from "@/lib/escape-regexp";

describe("escapeRegExp", () => {
  it.each([
    ["a single backslash", "a\\b", "ab"],
    ["consecutive backslashes", "a\\\\b", "a\\b"],
    ["a trailing backslash", "path\\", "path"],
    ["backslashes mixed with metacharacters", "a\\+\\(b)", "a+(b)"],
    ["parentheses and pipes", "(a|b)", "a"],
    ["brackets and braces", "[a]{2}", "aa"],
    ["asterisks, question marks, and dots", "a.*b?", "ab"],
    ["anchors and dollar signs", "^price$", "price"],
    ["ordinary technology names", "Kubernetes", "KubernetesX"],
    ["technology punctuation", "Node.js", "NodeXjs"],
    ["technology plus signs", "C++", "C"],
  ])("matches %s literally", (_description, literal, different) => {
    const pattern = new RegExp("^(?:" + escapeRegExp(literal) + ")$");

    expect(pattern.test(literal)).toBe(true);
    expect(pattern.test(different)).toBe(false);
  });
});
