import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { collectAuthorCommits, requireUnthrottled } from "@/lib/github-search";
import { getSessionWithToken } from "@/lib/get-session-token";
import { fetchUserRepos } from "@/lib/github";
import { getAllAccounts, type LinkedAccount } from "@/lib/github-accounts";
import { resolveAppUser } from "@/lib/resolve-user";
import { NextRequest } from "next/server";
import {
  isMetricsCacheBypassed,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import { ExplorerRepoCardData } from "@/lib/repo-analytics-types";

export const dynamic = "force-dynamic";

interface CommitSearchItem {
  commit: { author: { date: string } };
  repository: { full_name: string };
}

function parseAccountScope(accountId: string | null): {
  targetAccountId: string | null;
  orgName: string | null;
} | null {
  if (!accountId) return { targetAccountId: null, orgName: null };
  if (!accountId.startsWith("org:")) {
    return { targetAccountId: accountId, orgName: null };
  }

  const parts = accountId.split(":");
  if (parts.length !== 3 || !parts[1] || !parts[2]) return null;
  return { targetAccountId: parts[1], orgName: parts[2] };
}

export async function GET(req: NextRequest) {
  const sessionData = await getSessionWithToken();
  if (!sessionData) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = sessionData.session;
  const accessToken = sessionData.accessToken;
  const githubId = session.githubId;
  const githubLogin = session.githubLogin;
  if (!githubId || !githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const requestedAccountId = req.nextUrl.searchParams.get("accountId");
  const accountScope = parseAccountScope(requestedAccountId);
  if (!accountScope) {
    return Response.json({ error: "Invalid account ID" }, { status: 400 });
  }

  let accounts: LinkedAccount[] = [
    {
      token: accessToken,
      githubId,
      githubLogin,
    },
  ];

  if (requestedAccountId && requestedAccountId !== "combined") {
    const user = await resolveAppUser(githubId, githubLogin);
    if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

    const allAccounts = await getAllAccounts(
      {
        token: accessToken,
        githubId,
        githubLogin,
      },
      user.id
    );
    const target = allAccounts.find(
      (account) => account.githubId === accountScope.targetAccountId
    );
    if (!target) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }
    accounts = [target];
  } else if (requestedAccountId === "combined") {
    const user = await resolveAppUser(githubId, githubLogin);
    if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
    accounts = await getAllAccounts(
      {
        token: accessToken,
        githubId,
        githubLogin,
      },
      user.id
    );
  }

  const bypass = isMetricsCacheBypassed(req);
  const key = metricsCacheKey(githubId, "repo-explorer-v2" as any, {
    days: 7,
    accountId: requestedAccountId ?? "primary",
    orgName: accountScope.orgName,
  });

  try {
    const data = await withMetricsCache(
      { bypass, key, ttlSeconds: 30 * 60 },
      async () => {
        // Paginate through all pages (up to 1000 repos) so users with more
        // than 100 repositories see their complete list — fixes #2843.
        const since = new Date();
        since.setDate(since.getDate() - 30);
        const sinceStr = since.toISOString().slice(0, 10);

        const repoByName = new Map<
          string,
          Awaited<ReturnType<typeof fetchUserRepos>>[number]
        >();
        const repoCommits: Record<string, string[]> = {};

        for (const account of accounts) {
          const [accountRepos, commitResult] = await Promise.all([
            fetchUserRepos(account.token, { perPage: 100, maxPages: 10 }),
            collectAuthorCommits<CommitSearchItem>(
              account.githubLogin,
              sinceStr,
              account.token,
              { fresh: bypass }
            ),
          ]);
          const { items } = requireUnthrottled(commitResult);

          for (const repo of accountRepos) {
            if (
              accountScope.orgName &&
              repo.full_name.split("/")[0].toLowerCase() !==
                accountScope.orgName.toLowerCase()
            ) {
              continue;
            }
            if (!repoByName.has(repo.full_name)) {
              repoByName.set(repo.full_name, repo);
            }
          }

          for (const item of items) {
            const repoName = item.repository.full_name;
            if (
              accountScope.orgName &&
              repoName.split("/")[0].toLowerCase() !==
                accountScope.orgName.toLowerCase()
            ) {
              continue;
            }
            (repoCommits[repoName] ??= []).push(item.commit.author.date);
          }
        }

        const result: ExplorerRepoCardData[] = [];

        for (const repo of repoByName.values()) {
          const commitDates = repoCommits[repo.full_name] || [];
          const commitCount = commitDates.length;

          const dayMap: Record<string, number> = {};
          for (let i = 6; i >= 0; i--) {
            const d = new Date();
            d.setUTCDate(d.getUTCDate() - i);
            dayMap[d.toISOString().slice(0, 10)] = 0;
          }

          for (const dateStr of commitDates) {
            // The date keeps the offset git recorded; read it in UTC like dayMap.
            const dStr = new Date(dateStr).toISOString().slice(0, 10);
            if (dayMap[dStr] !== undefined) {
              dayMap[dStr]++;
            }
          }

          const activity7d = Object.entries(dayMap).map(([date, count]) => {
            const d = new Date(date);
            const dayName = d.toLocaleDateString("en-US", {
              weekday: "short",
              timeZone: "UTC",
            });
            return { day: dayName, commits: count };
          });

          result.push({
            id: String(repo.id),
            name: repo.name,
            fullName: repo.full_name,
            commitCount,
            createdAt: repo.created_at,
            updatedAt: repo.updated_at,
            primaryLanguage: repo.language ?? undefined,
            htmlUrl: repo.html_url,
            activity7d,
          });
        }

        result.sort(
          (a, b) =>
            b.commitCount - a.commitCount ||
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );

        return { repos: result };
      }
    );
    return Response.json(data);
  } catch (error) {
    const githubLimit = githubRateLimitResponse(error);
    if (githubLimit) return githubLimit;

    console.error(error);
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
