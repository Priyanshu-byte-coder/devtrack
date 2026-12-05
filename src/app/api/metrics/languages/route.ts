import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import {
  languageSharesByCommits,
  type RepoLanguages,
} from "@/lib/language-shares";
import { collectAuthorCommits, requireUnthrottled } from "@/lib/github-search";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  isMetricsCacheBypassed,
  metricsCacheKey,
  withMetricsCache,
  METRICS_CACHE_TTL_SECONDS,
} from "@/lib/metrics-cache";
import { getAccountToken } from "@/lib/github-accounts";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";

export const dynamic = "force-dynamic";
const GITHUB_API = "https://api.github.com";

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin)
    return Response.json({ error: "Unauthorized" }, { status: 401 });

  const accountId = req.nextUrl.searchParams.get("accountId");
  const bypass = isMetricsCacheBypassed(req);

  let token = session.accessToken;
  let githubLogin = session.githubLogin;
  let userId = session.githubId ?? session.githubLogin;

  if (accountId && accountId !== session.githubId) {
    if (!session.githubId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userRow = await resolveAppUser(session.githubId, session.githubLogin);
    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const accountToken = await getAccountToken(userRow.id, accountId);
    if (!accountToken) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }
    const { data: accountRow } = await supabaseAdmin
      .from("user_github_accounts")
      .select("github_login")
      .eq("user_id", userRow.id)
      .eq("github_id", accountId)
      .single();
    if (!accountRow?.github_login) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }
    token = accountToken;
    githubLogin = accountRow.github_login;
    userId = accountId;
  }

  const rawDays = Number(req.nextUrl.searchParams.get("days") ?? "90");
  const days =
    Number.isFinite(rawDays) && rawDays > 0
      ? Math.min(Math.floor(rawDays), 365)
      : 90;
  const key = metricsCacheKey(userId, "languages" as any, {
    accountId: accountId || undefined,
    days,
  });

  try {
    const data = await withMetricsCache(
      { bypass, key, ttlSeconds: METRICS_CACHE_TTL_SECONDS.languages },
      async () => {
        const headers = {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
        };
        const since = new Date();
        since.setUTCDate(since.getUTCDate() - days);

        const { items } = requireUnthrottled(
          await collectAuthorCommits<{
            commit: { author: { date: string } };
            repository: { full_name: string };
          }>(githubLogin, since.toISOString().slice(0, 10), token, {
            fresh: bypass,
          })
        );
        // The user's commits per repository: languages are weighted by these,
        // and the 20 repositories with the most commits are the ones read.
        const commitsByRepo = new Map<string, number>();
        for (const item of items) {
          const name = item.repository.full_name;
          commitsByRepo.set(name, (commitsByRepo.get(name) ?? 0) + 1);
        }
        const topRepoNames = [...commitsByRepo.keys()]
          .sort((a, b) => commitsByRepo.get(b)! - commitsByRepo.get(a)!)
          .slice(0, 20);
        const repoLanguages: RepoLanguages[] = [];
        const failedRepos: Array<{
          name: string;
          statusCode?: number;
          error: string;
        }> = [];

        await Promise.all(
          topRepoNames.map(async (repoName) => {
            try {
              const repoCacheKey = metricsCacheKey(
                userId,
                "repo_languages" as any,
                { repoName }
              );

              const langs = await withMetricsCache(
                {
                  bypass,
                  key: repoCacheKey,
                  ttlSeconds: METRICS_CACHE_TTL_SECONDS.languages,
                },
                async () => {
                  const res = await githubRequest(
                    `${GITHUB_API}/repos/${repoName}/languages`,
                    { headers, cache: "no-store" }
                  );

                  if (!res.ok) {
                    failedRepos.push({
                      name: repoName,
                      statusCode: res.status,
                      error: `GitHub API returned ${res.status}`,
                    });
                    return {};
                  }

                  return await res.json();
                }
              );
              repoLanguages.push({
                commits: commitsByRepo.get(repoName) ?? 0,
                languages: langs as Record<string, number>,
              });
            } catch (e) {
              const errorMessage =
                e instanceof Error ? e.message : "Unknown error";
              failedRepos.push({
                name: repoName,
                error: errorMessage,
              });
              console.warn(
                `[METRICS] Failed to fetch languages for ${repoName}: ${errorMessage}`,
                { userId, githubLogin }
              );
            }
          })
        );

        const languages = languageSharesByCommits(repoLanguages).slice(0, 6);

        const isComplete = failedRepos.length === 0;

        return {
          languages,
          isComplete,
          failedRepositoriesCount: failedRepos.length,
          ...(process.env.NODE_ENV === "development" && {
            failedRepositories: failedRepos,
          }),
        };
      }
    );
    return Response.json(data);
  } catch (e) {
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;

    const errorMessage = e instanceof Error ? e.message : "Unknown error";
    console.error("[METRICS] Language metrics endpoint error", {
      userId: session.githubId ?? session.githubLogin,
      error: errorMessage,
    });
    return Response.json(
      { error: "GitHub API error", isComplete: false },
      { status: 502 }
    );
  }
}
