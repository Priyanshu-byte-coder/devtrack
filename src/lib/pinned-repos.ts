import { githubRequest } from "@/lib/github-request";
import { LANGUAGE_COLORS } from "@/lib/language-colors";

export interface PinnedRepoDetails {
  name: string;
  description: string | null;
  url: string;
  stargazerCount: number;
  forkCount: number;
  primaryLanguage: { name: string; color: string } | null;
  sparkline: number[];
}

export async function fetchPinnedRepoDetails(
  githubLogin: string,
  pinnedRepos: string[],
  token: string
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

  const results = await Promise.all(
    pinnedRepos.map(async (repoFullName) => {
      try {
        // 1. Fetch basic repository metadata
        const repoRes = await githubRequest(
          `${GITHUB_API}/repos/${repoFullName}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/vnd.github+json",
            },
            cache: "no-store",
          }
        );

        if (!repoRes.ok) {
          // Gracefully skip private/deleted/not found repos
          return null;
        }

        const repoData = await repoRes.json();

        // 2. Fetch commits by author for the last 30 days
        const commitsRes = await githubRequest(
          `${GITHUB_API}/repos/${repoFullName}/commits?author=${githubLogin}&since=${sinceStr}&per_page=100`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/vnd.github+json",
            },
            cache: "no-store",
          }
        );

        const commitsData = commitsRes.ok ? await commitsRes.json() : [];
        const commitsArray = Array.isArray(commitsData) ? commitsData : [];

        // Count commits by UTC day (YYYY-MM-DD).
        const dailyCounts: Record<string, number> = {};
        for (const item of commitsArray) {
          if (item?.commit?.author?.date) {
            const dateStr = item.commit.author.date.slice(0, 10);
            dailyCounts[dateStr] = (dailyCounts[dateStr] ?? 0) + 1;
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
