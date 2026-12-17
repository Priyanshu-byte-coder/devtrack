import "server-only";
import { supabaseAdmin } from "@/lib/supabase";
import { openIssueCountUrl, readOpenIssueCount } from "@/lib/open-issue-count";
import type { RepoStats } from "@/components/landing/arcade/types";

const GITHUB_API_ORIGIN = "https://api.github.com";

/**
 * GitHub returns at most 100 contributors per page, and DevTrack has more
 * than that, so the list is read page by page. 10 pages = 1,000 contributors.
 */
const MAX_CONTRIBUTOR_PAGES = 10;

/**
 * The `rel="next"` URL from a GitHub `Link` header, or null on the last page.
 * Only api.github.com URLs are followed, so the token never goes elsewhere.
 */
function nextPageUrl(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(",")) {
    const match = /<([^>]+)>\s*;\s*rel="next"/.exec(part);
    if (!match) continue;
    try {
      const url = new URL(match[1]);
      return url.origin === GITHUB_API_ORIGIN ? url.toString() : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * DevTrack's own repository stats (stars, contributors, merged PRs) for the
 * landing and sponsor pages. Each GitHub call is cached by fetch for up to
 * an hour; failures fall back to zeros rather than breaking the page.
 */
export async function fetchRepoStats(): Promise<RepoStats> {
  if (
    process.env.NEXTAUTH_SECRET ===
      "test-nextauth-secret-for-playwright-tests" ||
    process.env.PLAYWRIGHT_TEST === "true"
  ) {
    return {
      stars: 10,
      forks: 5,
      openIssues: 2,
      contributorCount: 3,
      goodFirstIssues: 1,
      contributors: [],
      totalCommits: 0,
      mergedPRs: 0,
    };
  }

  const token = process.env.GITHUB_TOKEN;
  const GH_HEADERS: Record<string, string> = {
    Accept: "application/vnd.github.v3+json",
    "User-Agent": "devtrack-landing-stats",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
  const OPTS = (ttl: number) => ({
    next: { revalidate: ttl },
    headers: GH_HEADERS,
  });
  const fetchJson = async (url: string, ttl: number): Promise<unknown> => {
    try {
      const res = await fetch(url, OPTS(ttl));
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  };
  const fetchPage = async (
    url: string,
    ttl: number
  ): Promise<{ items: unknown[]; next: string | null } | null> => {
    try {
      const res = await fetch(url, OPTS(ttl));
      if (!res.ok) return null;
      const body: unknown = await res.json();
      if (!Array.isArray(body)) return null;
      return { items: body, next: nextPageUrl(res.headers.get("link")) };
    } catch {
      return null;
    }
  };
  /**
   * Every item of a paginated GitHub list, following `Link: rel="next"`.
   * Null when the first page fails, so callers keep their zero fallback; if a
   * later page fails, the pages already read are kept.
   */
  const fetchAllPages = async (
    url: string,
    ttl: number,
    maxPages: number
  ): Promise<unknown[] | null> => {
    const items: unknown[] = [];
    let next: string | null = url;
    let pages = 0;
    while (next && pages < maxPages) {
      const page = await fetchPage(next, ttl);
      if (!page) break;
      items.push(...page.items);
      next = page.next;
      pages++;
    }
    return pages > 0 ? items : null;
  };

  try {
    const [issuesRaw, repoRaw, contribRaw, gfiRaw, prsRaw] = await Promise.all([
      fetchJson(openIssueCountUrl("Priyanshu-byte-coder/devtrack"), 1800),
      fetchJson(
        "https://api.github.com/repos/Priyanshu-byte-coder/devtrack",
        3600
      ),
      fetchAllPages(
        "https://api.github.com/repos/Priyanshu-byte-coder/devtrack/contributors?per_page=100",
        3600,
        MAX_CONTRIBUTOR_PAGES
      ),
      // Search API supports is:issue so pull requests with the label are excluded.
      fetchJson(
        "https://api.github.com/search/issues?q=repo:Priyanshu-byte-coder/devtrack+label:%22good+first+issue%22+is:issue+is:open&per_page=1",
        1800
      ),
      fetchJson(
        "https://api.github.com/search/issues?q=repo:Priyanshu-byte-coder/devtrack+type:pr+is:merged&per_page=1",
        3600
      ),
    ]);

    const repo =
      repoRaw && typeof repoRaw === "object" && !Array.isArray(repoRaw)
        ? (repoRaw as Record<string, unknown>)
        : null;
    const contributors = Array.isArray(contribRaw)
      ? contribRaw.filter(
          (c): c is Record<string, unknown> =>
            Boolean(c) && typeof c === "object" && !Array.isArray(c)
        )
      : [];
    const gfiData =
      gfiRaw && typeof gfiRaw === "object" && !Array.isArray(gfiRaw)
        ? (gfiRaw as { total_count?: unknown; items?: unknown })
        : null;
    const gfiIssues = Array.isArray(gfiData?.items) ? gfiData.items : [];
    const gfiCount =
      typeof gfiData?.total_count === "number"
        ? gfiData.total_count
        : gfiIssues.length;
    const prsData =
      prsRaw && typeof prsRaw === "object" && !Array.isArray(prsRaw)
        ? (prsRaw as { total_count?: unknown })
        : null;

    // Total commits = sum of all contributors' contribution counts
    const totalCommits = contributors.reduce(
      (sum, c) =>
        sum + (typeof c.contributions === "number" ? c.contributions : 0),
      0
    );
    const mergedPRs =
      typeof prsData?.total_count === "number" ? prsData.total_count : 0;

    let mappedContributors = contributors.slice(0, 20).map((c) => ({
      login: String(c.login ?? ""),
      avatar_url: String(c.avatar_url ?? ""),
      html_url: String(c.html_url ?? ""),
      isSponsor: false,
    }));

    if (mappedContributors.length > 0 && supabaseAdmin) {
      try {
        const logins = mappedContributors.map((c) => c.login);
        const { data: sponsors } = await supabaseAdmin
          .from("users")
          .select("github_login")
          .in("github_login", logins)
          .eq("is_sponsor", true);

        if (sponsors && sponsors.length > 0) {
          const sponsorSet = new Set(
            sponsors.map((s: { github_login: string }) => s.github_login)
          );
          mappedContributors = mappedContributors.map((c) => ({
            ...c,
            isSponsor: sponsorSet.has(c.login),
          }));
        }
      } catch (e) {
        // Supabase not configured locally — skip sponsor enrichment, show contributors as-is
      }
    }

    return {
      stars:
        typeof repo?.stargazers_count === "number" ? repo.stargazers_count : 0,
      forks: typeof repo?.forks_count === "number" ? repo.forks_count : 0,
      openIssues: readOpenIssueCount(issuesRaw),
      contributorCount: contributors.length,
      goodFirstIssues: gfiCount,
      contributors: mappedContributors,
      totalCommits,
      mergedPRs,
    };
  } catch (e) {
    return {
      stars: 0,
      forks: 0,
      openIssues: null,
      contributorCount: 0,
      goodFirstIssues: 0,
      contributors: [],
      totalCommits: 0,
      mergedPRs: 0,
    };
  }
}
