import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseGroqReport } from "@/lib/personality-analysis";
import {
  FALLBACK_QUESTIONS,
  normalizeTutorQuestions,
} from "@/lib/project-tutor-questions";
import { safeParseJSON } from "@/lib/cv/cv-ai-generator";

const report = {
  archetype: "The Night Owl",
  tagline: "Ships after midnight",
  description: "Most commits land late.",
  strengths: ["Focus", "Consistency", "Shipping", "Reviews", "Extra"],
  funFact: "Peak hour is 1am.",
};

describe("parseGroqReport", () => {
  it("parses a report wrapped in a preamble and code fence", () => {
    const raw = `Here's the personality report:\n\`\`\`json\n${JSON.stringify(
      report
    )}\n\`\`\``;
    const parsed = parseGroqReport(raw);
    expect(parsed?.archetype).toBe("The Night Owl");
    expect(parsed?.strengths).toEqual([
      "Focus",
      "Consistency",
      "Shipping",
      "Reviews",
    ]);
  });

  it("returns null when a required field is missing", () => {
    const { funFact: _omit, ...partial } = report;
    expect(parseGroqReport(JSON.stringify(partial))).toBeNull();
  });

  it("returns null for non-JSON replies", () => {
    expect(parseGroqReport("Sorry, I can't help with that.")).toBeNull();
    expect(parseGroqReport("[1, 2, 3]")).toBeNull();
  });
});

describe("normalizeTutorQuestions", () => {
  it("keeps well-formed string questions", () => {
    const raw = JSON.stringify({
      easy: ["E1", "E2"],
      medium: ["M1"],
      advanced: ["A1", "A2", "A3"],
    });
    expect(normalizeTutorQuestions(raw)).toEqual({
      easy: ["E1", "E2"],
      medium: ["M1"],
      advanced: ["A1", "A2", "A3"],
    });
  });

  it("converts { question } objects to strings so the client can render them", () => {
    const raw = `Here you go:\n\`\`\`json\n${JSON.stringify({
      easy: [{ question: "What does it do?" }, { text: "Why Next.js?" }],
      medium: ["How is state managed?"],
      advanced: ["How would it scale?"],
    })}\n\`\`\``;
    const result = normalizeTutorQuestions(raw);
    expect(result.easy).toEqual(["What does it do?", "Why Next.js?"]);
    for (const level of ["easy", "medium", "advanced"] as const) {
      expect(result[level].every((q) => typeof q === "string")).toBe(true);
    }
  });

  it("unwraps a { questions: {...} } envelope", () => {
    const raw = JSON.stringify({
      questions: { easy: ["E"], medium: ["M"], advanced: ["A"] },
    });
    expect(normalizeTutorQuestions(raw)).toEqual({
      easy: ["E"],
      medium: ["M"],
      advanced: ["A"],
    });
  });

  it("falls back per level when a level is missing or empty", () => {
    const raw = JSON.stringify({ easy: ["E"], medium: [], advanced: [42] });
    expect(normalizeTutorQuestions(raw)).toEqual({
      easy: ["E"],
      medium: FALLBACK_QUESTIONS.medium,
      advanced: FALLBACK_QUESTIONS.advanced,
    });
  });

  it("trims, drops blanks and caps the number and length of questions", () => {
    const raw = JSON.stringify({
      easy: ["  padded  ", "   ", "a".repeat(800), "4", "5", "6", "7"],
      medium: ["M"],
      advanced: ["A"],
    });
    const { easy } = normalizeTutorQuestions(raw);
    expect(easy[0]).toBe("padded");
    expect(easy[1]).toHaveLength(500);
    expect(easy).toHaveLength(5);
  });

  it("returns the full fallback set for non-JSON replies", () => {
    expect(
      normalizeTutorQuestions(
        "AI insights unavailable — GROQ_API_KEY not configured."
      )
    ).toEqual(FALLBACK_QUESTIONS);
  });
});

describe("safeParseJSON (CV generator)", () => {
  it("recovers an array when the trailing note contains brackets", () => {
    const raw =
      'Here are the bullets: [{"text": "Shipped OAuth"}] (I skipped [WIP] repos)';
    expect(safeParseJSON(raw, "array")).toEqual([{ text: "Shipped OAuth" }]);
  });

  it("keeps its default behaviour of accepting objects or arrays", () => {
    expect(safeParseJSON('{"summary": "x"}')).toEqual({ summary: "x" });
    expect(safeParseJSON("[1]")).toEqual([1]);
  });
});
