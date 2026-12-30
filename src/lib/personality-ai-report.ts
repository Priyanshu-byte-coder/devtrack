import { extractJson } from "@/lib/llm-json";
import type { PersonalityReport } from "@/lib/personality-analysis";

/** The prose a model writes for the report; everything else is computed. */
export type PersonalityAiProse = Pick<
  PersonalityReport,
  "archetype" | "tagline" | "description" | "strengths" | "funFact"
>;

const MAX_STRENGTHS = 4;

function nonBlank(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * A strength with runs of whitespace collapsed, so "deep  focus" and
 * "Deep focus" compare equal once lower-cased. Without this, a model that
 * repeats a strength with different casing/spacing puts the same pill on
 * the card two or three times, and the repeats eat slots under the cap.
 */
export function normalizePersonalityStrength(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/**
 * Validates a model's reply to `personalityReportPrompt`. Returns null when
 * any field is unusable, so the caller keeps the rule-based report instead
 * of rendering a half-empty card.
 */
export function parsePersonalityAiReport(
  raw: string
): PersonalityAiProse | null {
  const parsed = extractJson<Record<string, unknown>>(raw, {
    expect: "object",
  });
  if (!parsed || !Array.isArray(parsed.strengths)) {
    return null;
  }

  const archetype = nonBlank(parsed.archetype);
  const tagline = nonBlank(parsed.tagline);
  const description = nonBlank(parsed.description);
  const funFact = nonBlank(parsed.funFact);
  const seen = new Set<string>();
  const strengths = parsed.strengths
    .map(nonBlank)
    .filter((s): s is string => s !== null)
    .map(normalizePersonalityStrength)
    .filter((s) => {
      const key = s.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_STRENGTHS);
  
  if (!archetype || !tagline || !description || !funFact || !strengths.length) {
    return null;
  }

  return { archetype, tagline, description, strengths, funFact };
}
