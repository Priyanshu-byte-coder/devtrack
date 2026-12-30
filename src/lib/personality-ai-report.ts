import { extractValidatedObject } from "@/lib/llm-json";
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
 * Validates a model's reply to `personalityReportPrompt`. Returns null when
 * any field is unusable, so the caller keeps the rule-based report instead
 * of rendering a half-empty card.
 */
export function parsePersonalityAiReport(
  raw: string
): PersonalityAiProse | null {
  return extractValidatedObject(raw, validateReport);
}

function validateReport(
  parsed: Record<string, unknown>
): PersonalityAiProse | null {
  if (!Array.isArray(parsed.strengths)) {
    return null;
  }

  const archetype = nonBlank(parsed.archetype);
  const tagline = nonBlank(parsed.tagline);
  const description = nonBlank(parsed.description);
  const funFact = nonBlank(parsed.funFact);
  const strengths = parsed.strengths
    .map(nonBlank)
    .filter((s): s is string => s !== null)
    .slice(0, MAX_STRENGTHS);

  if (!archetype || !tagline || !description || !funFact || !strengths.length) {
    return null;
  }
  return { archetype, tagline, description, strengths, funFact };
}
