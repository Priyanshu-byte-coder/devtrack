import { normalizeGitHubUsername } from "./validate-github-username";

/**
 * Parse a GitHub username, @mention, or profile link from a form field.
 * Profile links may omit the scheme (`github.com/user`), as people often
 * type them that way.
 */
export function parseGitHubLookup(value: string): string | null {
  const input = value.trim();

  // Match the original path, not a URL-normalized one: /repo/../user is
  // still a deeper path, not a profile link. Query/fragment tabs are fine.
  const profile = input.match(
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#]+)\/?(?:[?#].*)?$/i
  );
  const username = profile ? profile[1] : input.replace(/^@/, "");
  return normalizeGitHubUsername(username);
}
