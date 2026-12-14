import { githubRequest } from "@/lib/github-request";
import { LANGUAGE_COLORS } from "@/lib/language-colors";
import { isValidGitHubUsername } from "@/lib/validate-github-username";

/** At most this many repositories can be pinned. */
export const MAX_PINNED_REPOS = 3;

// Bound GitHub calls on profiles with several high-activity pins.
const MAX_SPARKLINE_PAGES = 5;
const SPARKLINE_PAGE_SIZE = 100;

// GitHub repository names: letters, digits, ".", "-" and "_", up to 100.
const REPO_NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * True for an "owner/name" repository full name. Pins go straight into
 * GitHub API paths, so anything else (extra slashes, "..", escapes) is
 * refused rather than requested.
 */
export function isValidRepoFullName(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const [owner, name, ...rest] = value.split("/");
  return (
    rest.length === 0 &&
    isValidGitHubUsername(owner) &&
    name !== undefined &&
    REPO_NAME_RE.test(name) &&
    name !== "." &&
    name !== ".."
  );
}

export interface PinnedRepoDetails {
  name: string;
  description: string | null;
  url: string;
  stargazerCount: number;
  forkCount: number;
  primaryLanguage: { name: string; color: string } | null;
  sparkline: number[];
}

/**
 * Details and a 30-day commit sparkline for a member's pinned repositories.
 *
 * `audience` says whose eyes the result is for. "owner" is the member's own
 * dashboard, looked up with their own token, so their private pins show.
 * "public" is the public profile, looked up with the server's credential,
 * which can read repositories the member can't: only repositories GitHub
 * reports as public are returned there.
 */
export async function fetchPinnedRepoDetails(
  githubLogin: string,
  pinnedRepos: string[],
  token: string,
  audience: "owner" | "public"
): Promise<PinnedRepoDetails[]> {
  const GITHUB_API = "https://api.github.com";
  // Use the same UTC calendar window for the query and the chart.
  const firstDay = new Date();
  firstDay.setUTCHours(0, 0, 0, 0);
  firstDay.setUTCDate(firstDay.getUTCDate() - 29);
  const sinceStr = firstDay.toISOString();
  const dates = Array.from({ length: 30 }, (_, i) => {
    const day = new Date(firstDay);
    day.setUTCDate(day.getUTCDate() + i);
    return day.toISOString().slice(0, 10);
  });

  // No token (a self-hosted instance without one): ask anonymously rather
  // than send an empty bearer token.
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const results = await Promise.all(
    pinnedRepos.filter(isValidRepoFullName).map(async (repoFullName) => {
      try {
        // 1. Fetch basic repository metadata
        const repoRes = await githubRequest(
          `${GITHUB_API}/repos/${repoFullName}`,
          { headers, cache: "no-store" }
        );

        if (!repoRes.ok) {
          // Gracefully skip private/deleted/not found repos
          return null;
        }

        const repoData = await repoRes.json();
        // "internal" (enterprise) repositories report private: false, so
        // visibility has to say public too.
        if (
          audience === "public" &&
          (repoData?.private !== false || repoData?.visibility !== "public")
        )
          return null;

        // Count UTC-day commits across pages. The next relation is only a
        // continuation signal; the token is never sent to a URL from a header.
        const commitsUrl = new URL(
          `${GITHUB_API}/repos/${repoFullName}/commits`
        );
        commitsUrl.search = new URLSearchParams({
          author: githubLogin,
          since: sinceStr,
          per_page: String(SPARKLINE_PAGE_SIZE),
        }).toString();
        const dailyCounts: Record<string, number> = {};
        for (let page = 1; page <= MAX_SPARKLINE_PAGES; page++) {
          if (page > 1) commitsUrl.searchParams.set("page", String(page));
          try {
            const response = await githubRequest(commitsUrl.toString(), {
              headers,
              cache: "no-store",
            });
            if (!response.ok) break;
            const commits: unknown = await response.json();
            if (!Array.isArray(commits)) break;
            for (const item of commits) {
              const date = item?.commit?.author?.date;
              if (typeof date !== "string") continue;
              const day = date.slice(0, 10);
              dailyCounts[day] = (dailyCounts[day] ?? 0) + 1;
            }
            const link = response.headers?.get("link");
            if (!link || !/;\s*rel="next"/.test(link)) break;
          } catch (error) {
            if (page === 1) throw error;
            // A later failure should not discard a pin we already populated.
            break;
          }
        }

        const sparkline = dates.map((day) => dailyCounts[day] ?? 0);

        return {
          name: repoFullName,
          description: repoData.description ?? null,
          url: repoData.html_url ?? `https://github.com/${repoFullName}`,
          stargazerCount: repoData.stargazers_count ?? 0,
          forkCount: repoData.forks_count ?? 0,
          primaryLanguage: repoData.language
            ? {
                name: repoData.language,
                color: LANGUAGE_COLORS[repoData.language] ?? "#8b949e",
              }
            : null,
          sparkline,
        };
      } catch (err) {
        console.error(
          `Failed to fetch spotlight details for ${repoFullName}:`,
          err
        );
        return null;
      }
    })
  );

  return results.filter((r): r is PinnedRepoDetails => r !== null);
}
