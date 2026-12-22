/**
 * Shared vocabulary for "Was this helpful?" feedback on AI outputs (#4378).
 *
 * Kept free of server-only imports so the client component and the API route
 * validate against exactly the same values. The database enforces the same
 * sets with CHECK constraints (see supabase/migrations/20261222000000_ai_feedback.sql).
 */

// AI surfaces that can be rated. Starts with the AI Mentor weekly summary;
// add a feature here (and to the DB check constraint) when another surface
// starts collecting feedback.
export const AI_FEEDBACK_FEATURES = ["ai_mentor"] as const;
export type AiFeedbackFeature = (typeof AI_FEEDBACK_FEATURES)[number];

// Optional reason offered after a not-helpful rating.
export const AI_FEEDBACK_REASONS = [
  "inaccurate",
  "too_generic",
  "wrong_numbers",
  "other",
] as const;
export type AiFeedbackReason = (typeof AI_FEEDBACK_REASONS)[number];

// Whether the rated output came from the AI provider or a deterministic
// fallback, so feedback on fallback text is not read as model quality.
export const AI_FEEDBACK_SOURCES = ["ai", "fallback"] as const;
export type AiFeedbackSource = (typeof AI_FEEDBACK_SOURCES)[number];

export interface AiFeedbackSubmission {
  feature: AiFeedbackFeature;
  /**
   * Identifies the rated output (e.g. the summary's day/week identifier)
   * without storing the output text. One row per user, feature and
   * output_key; re-rating upserts that row.
   */
  outputKey: string;
  helpful: boolean;
  /** Only meaningful when helpful is false; must be null otherwise. */
  reason: AiFeedbackReason | null;
  source: AiFeedbackSource;
  /** Provider model name when known, otherwise null. */
  model: string | null;
}
