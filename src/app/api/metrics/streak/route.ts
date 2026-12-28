import { fetchStreakDays, loadStreakSettings } from "@/lib/streak-data";
import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import { githubRequest } from "@/lib/github-request";
import { getServerSession } from "@/lib/server-session";
import { after, NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { getAllAccounts } from "@/lib/github-accounts";
import { isMetricsCacheBypassed } from "@/lib/metrics-cache";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { resolveGitHubAccountCredentials } from "@/lib/resolve-metrics-account";
import { resolveAppUser } from "@/lib/resolve-user";
import { calculateStreakFromDates } from "@/lib/streak";
import { checkAndRecordMilestone } from "@/lib/streak-milestone";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  // Session contains the GitHub OAuth token issued at sign-in.
  // githubLogin and githubId are both required: login for the GitHub query,
  // githubId for cache key scoping and multi-account lookups.
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin || !session.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = parseAccountParam(req.nextUrl.searchParams.get("accountId"));
  if (!parsed) {
    return invalidAccountParamResponse();
  }
  const bypass = isMetricsCacheBypassed(req);
  let appUserId: string | null = null;

  const userRow = await resolveAppUser(session.githubId, session.githubLogin);
  appUserId = userRow?.id ?? null;

  // accountId param requires a resolved app user — without one we can't look
  // up linked accounts or streak freezes stored in Supabase.
  if ((parsed.isCombined || parsed.accountId) && !appUserId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const settings = await loadStreakSettings(
    appUserId,
    req.nextUrl.searchParams.get("timezone")
  );
  if (!settings) {
    return Response.json({ error: "Invalid timezone" }, { status: 400 });
  }
  const { freezeDates, timeZone } = settings;

  // No accountId = use the primary signed-in GitHub account.
  if (!parsed.isCombined && !parsed.accountId) {
    try {
      const activeDates = await fetchStreakDays(
        session.githubLogin,
        session.accessToken,
        { bypass, userId: session.githubId },
        timeZone
      );
      const streakData = calculateStreakFromDates(
        activeDates,
        freezeDates,
        timeZone
      );

      if (appUserId && activeDates.complete && streakData.current > 0) {
        const current = streakData.current;
        after(() =>
          checkAndRecordMilestone(appUserId, current).catch(() => {})
        );
      }

      return Response.json({
        ...streakData,
        complete: activeDates.complete,
        partialReason: activeDates.partialReason,
      });
    } catch (error) {
      const limited = githubRateLimitResponse(error);
      if (limited) return limited;
      // A revoked token is not a server error: 401 token_expired lets the
      // client ask the member to reconnect GitHub (#5447).
      if (error instanceof GitHubAuthError) return githubAuthErrorResponse();
      // fetchStreakDays throws on GitHub API errors (rate limit, network failure).
      // Return 502 so the client shows an error state rather than a false 0-day streak.
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }
  }

  if (!appUserId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (parsed.isCombined) {
    const accounts = await getAllAccounts(
      {
        token: session.accessToken,
        githubId: session.githubId,
        githubLogin: session.githubLogin,
      },
      appUserId
    );

    // Each account makes its own GitHub request. Promise.allSettled is used so
    // one account's rate limit error doesn't block the other accounts from loading.
    const dateResults = await Promise.allSettled(
      accounts.map((account) =>
        fetchStreakDays(
          account.githubLogin,
          account.token,
          {
            bypass,
            userId: account.githubId,
          },
          timeZone
        )
      )
    );

    // Union all dates across accounts — a commit on any linked account counts
    // as an active day, so the combined streak reflects total coding activity.
    const unifiedDates = new Set<string>();
    for (const result of dateResults) {
      if (result.status === "fulfilled") {
        result.value.forEach((date) => unifiedDates.add(date));
      }
    }

    const failed = dateResults.find((result) => result.status === "rejected");
    if (failed?.status === "rejected") {
      const limited = githubRateLimitResponse(failed.reason);
      if (limited) return limited;
      if (failed.reason instanceof GitHubAuthError)
        return githubAuthErrorResponse();
      return Response.json(
        { error: "One or more accounts failed" },
        { status: 502 }
      );
    }
    const complete = dateResults.every(
      (result) => result.status === "fulfilled" && result.value.complete
    );
    const streakData = calculateStreakFromDates(
      unifiedDates,
      freezeDates,
      timeZone
    );

    if (complete && streakData.current > 0) {
      const current = streakData.current;
      after(() => checkAndRecordMilestone(appUserId, current).catch(() => {}));
    }

    return Response.json({ ...streakData, complete });
  }

  // Single specific account (optionally scoped to an organization) — resolve credentials.
  const targetAccountId = parsed.accountId!;
  const resolved = await resolveGitHubAccountCredentials(
    appUserId,
    targetAccountId,
    {
      token: session.accessToken,
      githubLogin: session.githubLogin,
      githubId: session.githubId,
    }
  );

  if (!resolved) {
    return Response.json({ error: "Account not found" }, { status: 404 });
  }

  try {
    // With an organization selected this counts commit days in its
    // repositories: the contribution calendar can't be scoped to one.
    const activeDates = await fetchStreakDays(
      resolved.githubLogin,
      resolved.token,
      {
        bypass,
        userId: resolved.githubId,
      },
      timeZone,
      parsed.orgName
    );
    const streakData = calculateStreakFromDates(
      activeDates,
      freezeDates,
      timeZone
    );

    if (
      activeDates.complete &&
      !parsed.orgName &&
      resolved.githubId === session.githubId &&
      streakData.current > 0
    ) {
      const current = streakData.current;
      after(() => checkAndRecordMilestone(appUserId, current).catch(() => {}));
    }

    return Response.json({
      ...streakData,
      complete: activeDates.complete,
      partialReason: activeDates.partialReason,
    });
  } catch (error) {
    const limited = githubRateLimitResponse(error);
    if (limited) return limited;
    if (error instanceof GitHubAuthError) return githubAuthErrorResponse();
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
