const ACTIVITY_DERIVED_UNITS = new Set([
  "commits",
  "prs",
  "reviews",
  "issues_closed",
  "issues_opened",
  "open_source_prs",
]);

/**
 * Normalize aliases of GitHub-derived units while preserving custom unit labels.
 */
export function normalizeGoalUnit(unit: string): string {
  const trimmed = unit.trim();
  const normalized = trimmed.toLowerCase();
  return ACTIVITY_DERIVED_UNITS.has(normalized) ? normalized : trimmed;
}

/** Return whether a stored or incoming unit represents GitHub-derived progress. */
export function isActivityDerivedGoalUnit(unit: string): boolean {
  return ACTIVITY_DERIVED_UNITS.has(unit.trim().toLowerCase());
}
