/** GitHub's repository open_issues_count also includes pull requests. */
export function openIssueCountUrl(repo: string): string {
  const query = new URLSearchParams({
    q: `repo:${repo} is:issue is:open`,
    per_page: "1",
  });
  return `https://api.github.com/search/issues?${query}`;
}

export function readOpenIssueCount(data: unknown): number | null {
  if (!data || typeof data !== "object") return null;
  const result = data as {
    total_count?: unknown;
    incomplete_results?: unknown;
  };
  return result.incomplete_results !== true &&
    typeof result.total_count === "number" &&
    Number.isSafeInteger(result.total_count) &&
    result.total_count >= 0
    ? result.total_count
    : null;
}
