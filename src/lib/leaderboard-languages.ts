/**
 * Languages the leaderboard can be filtered by.
 *
 * The chosen value ends up inside a GitHub repository search that runs with
 * each player's own token, so anything outside this list must never reach it:
 * extra words would become extra search qualifiers (for example `is:private`).
 */
export const LEADERBOARD_LANGUAGES = [
  { label: "TypeScript", value: "typescript" },
  { label: "JavaScript", value: "javascript" },
  { label: "Python", value: "python" },
  { label: "Go", value: "go" },
  { label: "Rust", value: "rust" },
  { label: "Java", value: "java" },
  { label: "C++", value: "c++" },
  { label: "C", value: "c" },
  { label: "C#", value: "c#" },
  { label: "PHP", value: "php" },
  { label: "Ruby", value: "ruby" },
  { label: "Kotlin", value: "kotlin" },
  { label: "Swift", value: "swift" },
  { label: "Dart", value: "dart" },
  { label: "Shell", value: "shell" },
] as const;

export type LeaderboardLanguage =
  (typeof LEADERBOARD_LANGUAGES)[number]["value"];

const ALLOWED = new Set<string>(
  LEADERBOARD_LANGUAGES.map((language) => language.value)
);

/**
 * The supported language for a raw `lang` value, or null when it is missing
 * or not one of {@link LEADERBOARD_LANGUAGES}.
 */
export function parseLeaderboardLanguage(
  value: string | null | undefined
): LeaderboardLanguage | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return ALLOWED.has(normalized) ? (normalized as LeaderboardLanguage) : null;
}
