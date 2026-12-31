import { githubRequest } from "@/lib/github-request";
import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { toDateStr } from "@/lib/date-utils";
import { calculateCurrentStreak } from "@/lib/streak";
import { normalizeGitHubUsername } from "@/lib/validate-github-username";
import {
  cacheGet,
  cacheSet,
  isMetricsCacheBypassed,
  metricsCacheKey,
  METRICS_CACHE_TTL_SECONDS,
} from "@/lib/metrics-cache";

export const dynamic = "force-dynamic";

const GITHUB_API = "https://api.github.com";

const COMMITS_PER_PAGE = 100;
/** The commit search API stops after 1,000 results, so ten pages is the ceiling. */
const MAX_COMMIT_PAGES = 10;

/**
 * Every commit the search returns, newest first, across pages.
 *
 * GitHub serves commit search results 100 at a time, and a busy developer has
 * more than one page in 90 days: reading only the first page capped the duel's
 * commit count and cut the streak short at the oldest commit on that page.
 * Returns null when a page fails, so the caller keeps its 502.
 */
async function fetchAllCommits(
  url: URL,
  token: string
): Promise<Array<{ commit: { author: { date: string } } }> | null> {
  const items: Array<{ commit: { author: { date: string } } }> = [];

  for (let page = 1; page <= MAX_COMMIT_PAGES; page += 1) {
    url.searchParams.set("page", String(page));
    const res = await githubRequest(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      },
      cache: "no-store",
    });
    if (!res.ok) return null;

    const data = await res.json();
    const pageItems: Array<{ commit: { author: { date: string } } }> =
      Array.isArray(data?.items) ? data.items : [];
    items.push(...pageItems);

    const total = typeof data?.total_count === "number" ? data.total_count : 0;
    if (pageItems.length < COMMITS_PER_PAGE || items.length >= total) break;
  }

  return items;
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const usernameParam = req.nextUrl.searchParams.get("username");
  if (!usernameParam) {
    return Response.json({ error: "Username required" }, { status: 400 });
  }

  let username = usernameParam.trim();
  if (username.length === 0) {
    return Response.json({ error: "Username required" }, { status: 400 });
  }

  if (username === "me") {
    username = session.githubLogin as string;
  }

  const normalizedUsername = normalizeGitHubUsername(username);
  if (!normalizedUsername) {
    return Response.json({ error: "Invalid GitHub username" }, { status: 400 });
  }

  const viewerId = String(session.githubId ?? session.githubLogin);
  const ttlSeconds = METRICS_CACHE_TTL_SECONDS.compare;
  const cacheKey = metricsCacheKey(viewerId, "compare", {
    target: normalizedUsername,
  });
  const bypassCache = isMetricsCacheBypassed(req);

  if (!bypassCache) {
    const cached = await cacheGet<Record<string, unknown>>(
      cacheKey,
      ttlSeconds
    );
    if (cached) {
      return Response.json({ ...cached, fromCache: true });
    }
  }

  try {
    const encodedUsername = encodeURIComponent(normalizedUsername);

    const userRes = await githubRequest(
      `${GITHUB_API}/users/${encodedUsername}`,
      {
        headers: { Authorization: `Bearer ${session.accessToken}` },
        cache: "no-store",
      }
    );

    if (!userRes.ok) {
      if (userRes.status === 404)
        return Response.json({ error: "User not found" }, { status: 404 });
      return Response.json(
        { error: "GitHub API error or User is private" },
        { status: 502 }
      );
    }
    const since90 = new Date();
    since90.setDate(since90.getDate() - 90);
    const since90Str = since90.toISOString().slice(0, 10);

    const since30 = new Date();
    since30.setDate(since30.getDate() - 30);
    const since30Str = since30.toISOString().slice(0, 10);

    const commitsUrl = new URL(`${GITHUB_API}/search/commits`);
    commitsUrl.searchParams.set(
      "q",
      `author:${normalizedUsername} author-date:>=${since90Str}`
    );
    commitsUrl.searchParams.set("per_page", String(COMMITS_PER_PAGE));
    commitsUrl.searchParams.set("sort", "author-date");
    commitsUrl.searchParams.set("order", "desc");

    const items = await fetchAllCommits(commitsUrl, session.accessToken);
    if (!items) {
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }

    let streak = 0;
    let commits30d = 0;
    let topLanguage = "Unknown";
    const weeklyMap: Record<string, number> = {};

    const daySet: Record<string, true> = {};
    for (const item of items) {
      // The date keeps the offset git recorded; read it in UTC like the streak.
      const dateStr = new Date(item.commit.author.date)
        .toISOString()
        .slice(0, 10);
      daySet[dateStr] = true;
      if (dateStr >= since30Str) {
        commits30d++;
      }

      const d = new Date(dateStr);
      const day = d.getUTCDay();
      const diff = day === 0 ? -6 : 1 - day;
      d.setUTCDate(d.getUTCDate() + diff);
      const weekKey = toDateStr(d);
      weeklyMap[weekKey] = (weeklyMap[weekKey] ?? 0) + 1;
    }

    streak = calculateCurrentStreak(Object.keys(daySet));

    const weeklyCommits: Array<{ week: string; commits: number }> = [];
    for (let i = 7; i >= 0; i--) {
      const d = new Date();
      const day = d.getUTCDay();
      const diff = day === 0 ? -6 : 1 - day;
      d.setUTCDate(d.getUTCDate() + diff - i * 7);
      const weekKey = toDateStr(d);
      weeklyCommits.push({ week: weekKey, commits: weeklyMap[weekKey] ?? 0 });
    }

    const reposUrl = new URL(`${GITHUB_API}/users/${encodedUsername}/repos`);
    reposUrl.searchParams.set("per_page", "100");
    reposUrl.searchParams.set("sort", "pushed");

    const reposRes = await githubRequest(reposUrl.toString(), {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      cache: "no-store",
    });

    if (!reposRes.ok) {
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }

    const reposData: Array<{ language: string | null; fork: boolean }> =
      await reposRes.json();
    const langCounts: Record<string, number> = {};
    for (const repo of reposData) {
      if (!repo.fork && repo.language) {
        langCounts[repo.language] = (langCounts[repo.language] || 0) + 1;
      }
    }
    const sortedLangs = Object.entries(langCounts).sort((a, b) => b[1] - a[1]);
    if (sortedLangs.length > 0) topLanguage = sortedLangs[0][0];

    const prsUrl = new URL(`${GITHUB_API}/search/issues`);
    prsUrl.searchParams.set("q", `type:pr author:${normalizedUsername}`);
    prsUrl.searchParams.set("per_page", "1");

    const prsRes = await githubRequest(prsUrl.toString(), {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      cache: "no-store",
    });
    if (!prsRes.ok) {
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }
    const prsData = await prsRes.json();
    const prs = prsData.total_count || 0;

    const payload = {
      username: normalizedUsername,
      streak,
      commits30d,
      topLanguage,
      prs,
      weeklyCommits,
    };

    await cacheSet(cacheKey, payload, ttlSeconds);

    return Response.json({ ...payload, fromCache: false });
  } catch (error) {
    const rateLimited = githubRateLimitResponse(error);
    if (rateLimited) return rateLimited;
    return Response.json(
      { error: "Failed to fetch comparison metrics" },
      { status: 502 }
    );
  }
}
