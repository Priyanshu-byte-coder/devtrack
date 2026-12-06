import type { WeeklyProductivityPromptParams } from "../../../src/lib/ai-prompts";
import { validateAiInsightsSummary } from "../../../src/lib/ai-insights-validation";

/**
 * Grades a Groq-generated weekly productivity summary against the prompt rules.
 * Returns one message per broken rule; an empty list means it passed.
 */
export function gradeSummary(
  summary: string,
  params: WeeklyProductivityPromptParams
): string[] {
  return validateAiInsightsSummary(summary, params).reasons;
}
