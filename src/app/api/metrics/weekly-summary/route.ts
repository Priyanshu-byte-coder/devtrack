import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import {
  collectAuthorCommits,
  collectGitHubSearch,
  requireUnthrottled,
  scopeCommits,
} from "@/lib/github-search";
import { getServerSession } from "@/lib/server-session";
import { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import {
  isMetricsCacheBypassed,
  metricsCacheKey,
  withMetricsCache,
} from "@/lib/metrics-cache";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAccountToken, getAllAccounts } from "@/lib/github-accounts";
import { resolveGitHubAccountCredentials } from "@/lib/resolve-metrics-account";
import { resolveAppUser } from "@/lib/resolve-user";
import { calculateStreakFromDates } from "@/lib/streak";
import {
  fetchStreakDays,
  loadStreakSettings,
  type StreakSettings,
} from "@/lib/streak-data";
import { toDateStr, utcToLocalDate } from "@/lib/date-utils";
import { shiftDateKey } from "@/lib/request-time-zone";
import { countWeeklyIssueActivity } from "@/lib/weekly-summary-issues";

export const dynamic = "force-dynamic";

/** Use calendar arithmetic for the viewer, not the server or the commit author. */
function weekWindow(now: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  // A wall-clock value encodes the viewer's local fields as UTC solely for
  // calendar arithmetic. It is NOT an instant until converted back below.
  const wallClock = (instant: number) => {
    const fields = Object.fromEntries(
      formatter.formatToParts(instant).map(({ type, value }) => [type, value])
    );
    return Date.UTC(
      +fields.year,
      +fields.month - 1,
      +fields.day,
      +fields.hour,
      +fields.minute,
      +fields.second,
      new Date(instant).getUTCMilliseconds()
    );
  };
  const DAY = 86_400_000;
  const toInstant = (wall: number) => {
    // Start with the offset before the target day. This picks the earlier
    // occurrence of a repeated time. For a skipped time, move forward by
    // the gap (the same disambiguation as native Date's local setters).
    const before = wall - DAY;
    const first = wall - (wallClock(before) - before);
    const error = wallClock(first) - wall;
    if (error === 0) return new Date(first);
    const second = first - error;
    return new Date(
      wallClock(second) === wall ? second : Math.max(first, second)
    );
  };

  const localNow = new Date(wallClock(now.getTime()));
  const today = toDateStr(localNow);
  const daysSinceMonday = (localNow.getUTCDay() + 6) % 7;
  const monday = Date.parse(today) - daysSinceMonday * DAY;
  return {
    now,
    timeZone,
    today,
    daysIntoWeek: daysSinceMonday + 1,
    currentWeekStart: toInstant(monday),
    prevWeekStart: toInstant(monday - 7 * DAY),
    // Same local weekday AND time, including across offset changes.
    prevWeekEnd: toInstant(localNow.getTime() - 7 * DAY),
    chartDates: Array.from({ length: 7 }, (_, i) => shiftDateKey(today, i - 6)),
  };
}

/**
 * The current streak as /api/metrics/streak counts it: a year of contribution
 * days plus their streak freezes, in the user's calendar timezone, with one
 * set of active days across every account in view. With an organization
 * selected it counts commit days in that organization instead (see
 * fetchStreakDays).
 */
async function currentStreak(
  settings: StreakSettings,
  accounts: { githubLogin: string; token: string; userId: string }[],
  bypass: boolean,
  orgName?: string | null
): Promise<number> {
  const results = await Promise.allSettled(
    accounts.map((account) =>
      fetchStreakDays(
        account.githubLogin,
        account.token,
        { bypass, userId: account.userId },
        settings.timeZone,
        orgName
      )
    )
  );
  const loaded = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : []
  );
  if (loaded.length === 0) throw (results[0] as PromiseRejectedResult).reason;

  const activeDates = new Set(loaded.flatMap((dates) => [...dates]));
  return calculateStreakFromDates(
    activeDates,
    settings.freezeDates,
    settings.timeZone
  ).current;
}

interface WeeklySummaryData {
  commits: {
    current: number;
    previous: number;
    delta: number;
    trend: "up" | "down" | "same";
  };
  prs: {
    thisWeek: { opened: number; merged: number };
    lastWeek: { opened: number; merged: number };
  };
  issues: {
    thisWeek: { opened: number; closed: number };
    lastWeek: { opened: number; closed: number };
  };
  activeDays: {
    thisWeek: number;
    lastWeek: number;
  };
  activeDates: {
    thisWeek: string[];
    lastWeek: string[];
  };
  topRepo: string | null;
  /**
   * Days of this week so far (1 = Monday). The lastWeek figures stop at the
   * same weekday and time last week, so both weeks cover the same span.
   */
  daysIntoWeek: number;
  repoBreakdown: { repoName: string; commits: number }[];
  dailyCommits: { date: string; commits: number }[];
  mostActiveDay: string | null;
  /** False when any total below was counted from only part of the data. */
  complete: boolean;
  partialReason?: string;
}

async function fetchWeeklySummaryForAccount(
  token: string,
  githubLogin: string,
  userId: string,
  bypass: boolean,
  window: ReturnType<typeof weekWindow>,
  orgName?: string | null
): Promise<WeeklySummaryData> {
  // Bump v whenever the shape of the cached summary changes.
  const key = metricsCacheKey(userId, "weekly-summary", {
    v: 4,
    timeZone: window.timeZone,
    today: window.today,
    ...(orgName ? { orgName } : {}),
  });

  return withMetricsCache({ bypass, key, ttlSeconds: 5 * 60 }, async () => {
    const {
      now,
      timeZone,
      currentWeekStart,
      prevWeekStart,
      prevWeekEnd,
      chartDates,
    } = window;
    // Fetch 14 days of data in a single query so both this week and last week
    // are covered with one Search API request instead of two.
    const fourteenDaysAgoStr = toDateStr(
      new Date(now.getTime() - 14 * 86400000)
    );

    // Both weeks come from the shared commit timeline, not a search of their own.
    const commitsData = requireUnthrottled(
      await collectAuthorCommits<{
        commit: { author: { date: string } };
        repository: { full_name: string };
      }>(githubLogin, fourteenDaysAgoStr, token, { fresh: bypass })
    );
    const commitItems = orgName
      ? scopeCommits(commitsData.items, { org: orgName })
      : commitsData.items;

    let commitsThisWeek = 0;
    let commitsPrevWeek = 0;
    const activeDaysThisWeek = new Set<string>();
    const activeDaysLastWeek = new Set<string>();
    const repoCounts = new Map<string, number>();
    const recent7DaysMap = new Map<string, number>();

    for (const item of commitItems) {
      const commitDate = new Date(item.commit.author.date);
      if (!Number.isFinite(commitDate.getTime()) || commitDate > now) continue;
      const dateStr = utcToLocalDate(commitDate, timeZone);

      if (dateStr >= chartDates[0]) {
        recent7DaysMap.set(dateStr, (recent7DaysMap.get(dateStr) ?? 0) + 1);
      }

      if (commitDate >= currentWeekStart) {
        commitsThisWeek++;
        activeDaysThisWeek.add(dateStr);

        const repoName = item.repository.full_name;
        repoCounts.set(repoName, (repoCounts.get(repoName) ?? 0) + 1);
      } else if (commitDate >= prevWeekStart && commitDate <= prevWeekEnd) {
        commitsPrevWeek++;
        activeDaysLastWeek.add(dateStr);
      }
    }

    // Find the repo with the most commits this week — shown as "top repo" on the widget.
    let topRepo: string | null = null;
    let topRepoCount = 0;
    Array.from(repoCounts.entries()).forEach(([repoName, count]) => {
      if (count > topRepoCount) {
        topRepo = repoName;
        topRepoCount = count;
      }
    });

    const orgQualifier = orgName ? ` org:${orgName}` : "";

    // Every page of PRs updated in the past 14 days, which covers both the
    // ones opened and the ones merged in either week.
    const prsData = requireUnthrottled(
      await collectGitHubSearch<{
        created_at: string;
        state: string;
        pull_request?: { merged_at: string | null };
      }>(
        "issues",
        `type:pr author:@me${orgQualifier} updated:>=${fourteenDaysAgoStr}`,
        token,
        {
          fresh: bypass,
        }
      )
    );

    let prsOpenedThisWeek = 0;
    let prsMergedThisWeek = 0;
    let prsOpenedLastWeek = 0;
    let prsMergedLastWeek = 0;

    // Same boundary logic as commits: a PR counts as opened in the week it
    // was created and as merged in the week it was merged.
    const weekOf = (timestamp: string | null | undefined) => {
      if (!timestamp) return null;
      const at = new Date(timestamp);
      if (at > now) return null;
      if (at >= currentWeekStart) return "this";
      if (at >= prevWeekStart && at <= prevWeekEnd) return "last";
      return null;
    };
    for (const item of prsData.items) {
      const opened = weekOf(item.created_at);
      if (opened === "this") prsOpenedThisWeek++;
      else if (opened === "last") prsOpenedLastWeek++;

      const merged = weekOf(item.pull_request?.merged_at);
      if (merged === "this") prsMergedThisWeek++;
      else if (merged === "last") prsMergedLastWeek++;
    }

    const commitDelta = commitsThisWeek - commitsPrevWeek;

    // Every page of issues opened in the past 14 days.
    const issuesData = requireUnthrottled(
      await collectGitHubSearch<{
        created_at: string;
        state: string;
        state_reason?: string | null;
      }>(
        "issues",
        `type:issue author:@me${orgQualifier} created:>=${fourteenDaysAgoStr}`,
        token,
        { fresh: bypass }
      )
    );

    // Opening and closing dates are independent events, so fetch closures by
    // closed date instead of assuming they happened in the creation week.
    const closedIssuesData = requireUnthrottled(
      await collectGitHubSearch<{
        created_at: string;
        closed_at?: string | null;
        state: string;
        state_reason?: string | null;
      }>(
        "issues",
        `type:issue author:@me${orgQualifier} closed:>=${fourteenDaysAgoStr}`,
        token,
        { fresh: bypass }
      )
    );

    const issueCounts = countWeeklyIssueActivity(
      issuesData.items,
      closedIssuesData.items,
      currentWeekStart,
      prevWeekStart,
      prevWeekEnd
    );

    const repoBreakdown = Array.from(repoCounts.entries())
      .map(([repoName, commits]) => ({ repoName, commits }))
      .sort((a, b) => b.commits - a.commits);

    const dailyCommits: { date: string; commits: number }[] = [];
    let mostActiveDay: string | null = null;
    let maxDailyCommits = -1;

    for (const dateStr of chartDates) {
      const commits = recent7DaysMap.get(dateStr) ?? 0;
      dailyCommits.push({ date: dateStr, commits });

      if (commits > maxDailyCommits) {
        maxDailyCommits = commits;
        if (commits > 0) mostActiveDay = dateStr;
      }
    }

    return {
      commits: {
        current: commitsThisWeek,
        previous: commitsPrevWeek,
        delta: commitDelta,
        trend: commitDelta > 0 ? "up" : commitDelta < 0 ? "down" : "same",
      },
      prs: {
        thisWeek: { opened: prsOpenedThisWeek, merged: prsMergedThisWeek },
        lastWeek: { opened: prsOpenedLastWeek, merged: prsMergedLastWeek },
      },
      issues: issueCounts,
      activeDays: {
        thisWeek: activeDaysThisWeek.size,
        lastWeek: activeDaysLastWeek.size,
      },
      activeDates: {
        thisWeek: [...activeDaysThisWeek].sort(),
        lastWeek: [...activeDaysLastWeek].sort(),
      },
      topRepo,
      daysIntoWeek: window.daysIntoWeek,
      repoBreakdown,
      dailyCommits,
      mostActiveDay,
      complete:
        commitsData.complete &&
        prsData.complete &&
        issuesData.complete &&
        closedIssuesData.complete,
      partialReason:
        commitsData.partialReason ??
        prsData.partialReason ??
        issuesData.partialReason ??
        closedIssuesData.partialReason,
    };
  });
}

export async function GET(req: NextRequest) {
  // Session contains the GitHub OAuth token issued at sign-in.
  // Both accessToken and githubLogin are required for all API calls below.
  const session = await getServerSession(authOptions);
  if (!session?.accessToken || !session.githubLogin) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.error === "TokenRevoked") {
    return githubAuthErrorResponse();
  }

  const parsed = parseAccountParam(req.nextUrl.searchParams.get("accountId"));
  if (!parsed) {
    return invalidAccountParamResponse();
  }
  const bypass = isMetricsCacheBypassed(req);
  const browserTimeZone = req.nextUrl.searchParams.get("timezone");
  const now = new Date();

  // If combined account view is requested
  if (parsed.isCombined) {
    if (!session.githubId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userRow = await resolveAppUser(session.githubId, session.githubLogin);
    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
      const settings = await loadStreakSettings(userRow.id, browserTimeZone);
      if (!settings) {
        return Response.json({ error: "Invalid timezone" }, { status: 400 });
      }
      const window = weekWindow(now, settings.timeZone);
      const combinedKey = metricsCacheKey(userRow.id, "weekly-summary", {
        accountId: "combined",
        // Ignore partial results cached before linked account failures were
        // excluded from the combined cache.
        v: 5,
        timeZone: window.timeZone,
        today: window.today,
      });
      const accounts = await getAllAccounts(
        {
          token: session.accessToken!,
          githubId: session.githubId!,
          githubLogin: session.githubLogin!,
        },
        userRow.id
      );

      let allAccountsLoaded = false;
      const data = await withMetricsCache(
        {
          bypass,
          key: combinedKey,
          // Permanent search limits are still cacheable; transient account
          // failures must be retried on the next ordinary dashboard request.
          ttlSeconds: () => (allAccountsLoaded ? 5 * 60 : 0),
        },
        async () => {
          const summaryPromises = accounts.map(async (acc) => {
            const token =
              acc.githubId === session.githubId
                ? session.accessToken
                : await getAccountToken(userRow.id, acc.githubId);
            if (!token) return null;
            return fetchWeeklySummaryForAccount(
              token,
              acc.githubLogin,
              acc.githubId,
              bypass,
              window
            );
          });

          const resultsRaw = await Promise.allSettled(summaryPromises);
          const results = resultsRaw
            .filter(
              (r): r is PromiseFulfilledResult<WeeklySummaryData> =>
                r.status === "fulfilled" && r.value !== null
            )
            .map((r) => r.value);

          if (results.length === 0) {
            const reasons = resultsRaw
              .filter(
                (r): r is PromiseRejectedResult => r.status === "rejected"
              )
              .map((r) => r.reason);
            const rateLimitError = reasons.find(
              (reason) => githubRateLimitResponse(reason) !== null
            );
            if (rateLimitError) throw rateLimitError;
            const authError = reasons.find(
              (reason) => reason instanceof GitHubAuthError
            );
            if (authError) throw authError;
            throw new Error(
              "No account weekly summaries were successfully fetched"
            );
          }

          allAccountsLoaded = results.length === accounts.length;

          // Merge the summaries
          const commitsCurrent = results.reduce(
            (sum, r) => sum + r.commits.current,
            0
          );
          const commitsPrevious = results.reduce(
            (sum, r) => sum + r.commits.previous,
            0
          );
          const commitsDelta = commitsCurrent - commitsPrevious;

          const prsThisWeekOpened = results.reduce(
            (sum, r) => sum + r.prs.thisWeek.opened,
            0
          );
          const prsThisWeekMerged = results.reduce(
            (sum, r) => sum + r.prs.thisWeek.merged,
            0
          );
          const prsLastWeekOpened = results.reduce(
            (sum, r) => sum + r.prs.lastWeek.opened,
            0
          );
          const prsLastWeekMerged = results.reduce(
            (sum, r) => sum + r.prs.lastWeek.merged,
            0
          );

          const issuesThisWeekOpened = results.reduce(
            (sum, r) => sum + r.issues.thisWeek.opened,
            0
          );
          const issuesThisWeekClosed = results.reduce(
            (sum, r) => sum + r.issues.thisWeek.closed,
            0
          );
          const issuesLastWeekOpened = results.reduce(
            (sum, r) => sum + r.issues.lastWeek.opened,
            0
          );
          const issuesLastWeekClosed = results.reduce(
            (sum, r) => sum + r.issues.lastWeek.closed,
            0
          );

          // A day two accounts both committed on is still one active day.
          const activeDatesThisWeek = [
            ...new Set(results.flatMap((r) => r.activeDates.thisWeek)),
          ].sort();
          const activeDatesLastWeek = [
            ...new Set(results.flatMap((r) => r.activeDates.lastWeek)),
          ].sort();

          const repoBreakdownMap = new Map<string, number>();
          for (const res of results) {
            for (const repo of res.repoBreakdown) {
              repoBreakdownMap.set(
                repo.repoName,
                (repoBreakdownMap.get(repo.repoName) ?? 0) + repo.commits
              );
            }
          }
          const combinedRepoBreakdown = Array.from(repoBreakdownMap.entries())
            .map(([repoName, commits]) => ({ repoName, commits }))
            .sort((a, b) => b.commits - a.commits);

          const dailyCommitsMap = new Map<string, number>();
          for (const res of results) {
            for (const day of res.dailyCommits) {
              dailyCommitsMap.set(
                day.date,
                (dailyCommitsMap.get(day.date) ?? 0) + day.commits
              );
            }
          }

          const combinedDailyCommits: { date: string; commits: number }[] = [];
          let mostActiveDay: string | null = null;
          let maxCommitsForDay = -1;
          for (const dateStr of window.chartDates) {
            const commits = dailyCommitsMap.get(dateStr) ?? 0;
            combinedDailyCommits.push({ date: dateStr, commits });
            if (commits > maxCommitsForDay) {
              maxCommitsForDay = commits;
              if (commits > 0) mostActiveDay = dateStr;
            }
          }

          return {
            commits: {
              current: commitsCurrent,
              previous: commitsPrevious,
              delta: commitsDelta,
              trend:
                commitsDelta > 0 ? "up" : commitsDelta < 0 ? "down" : "same",
            },
            prs: {
              thisWeek: {
                opened: prsThisWeekOpened,
                merged: prsThisWeekMerged,
              },
              lastWeek: {
                opened: prsLastWeekOpened,
                merged: prsLastWeekMerged,
              },
            },
            issues: {
              thisWeek: {
                opened: issuesThisWeekOpened,
                closed: issuesThisWeekClosed,
              },
              lastWeek: {
                opened: issuesLastWeekOpened,
                closed: issuesLastWeekClosed,
              },
            },
            activeDays: {
              thisWeek: activeDatesThisWeek.length,
              lastWeek: activeDatesLastWeek.length,
            },
            activeDates: {
              thisWeek: activeDatesThisWeek,
              lastWeek: activeDatesLastWeek,
            },
            topRepo: combinedRepoBreakdown[0]?.repoName ?? null,
            daysIntoWeek: window.daysIntoWeek,
            repoBreakdown: combinedRepoBreakdown,
            dailyCommits: combinedDailyCommits,
            mostActiveDay,
            complete: allAccountsLoaded && results.every((r) => r.complete),
            partialReason: allAccountsLoaded
              ? results.find((r) => r.partialReason)?.partialReason
              : "Some linked accounts could not be loaded",
          };
        }
      );

      const streak = await currentStreak(
        settings,
        accounts.map((acc) => ({
          githubLogin: acc.githubLogin,
          token: acc.token,
          userId: acc.githubId,
        })),
        bypass
      );
      return Response.json({ ...data, streak });
    } catch (e) {
      const githubLimit = githubRateLimitResponse(e);
      if (githubLimit) return githubLimit;
      if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
      return Response.json({ error: "GitHub API error" }, { status: 502 });
    }
  }

  let token = session.accessToken;
  let githubLogin = session.githubLogin;
  let userId = session.githubId ?? session.githubLogin;
  let appUserId: string | null = null;

  if (parsed.accountId && parsed.accountId !== session.githubId) {
    if (!session.githubId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userRow = await resolveAppUser(session.githubId, session.githubLogin);
    if (!userRow) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    const resolved = await resolveGitHubAccountCredentials(
      userRow.id,
      parsed.accountId,
      {
        token: session.accessToken,
        githubLogin: session.githubLogin,
        githubId: session.githubId,
      }
    );
    if (!resolved) {
      return Response.json({ error: "Account not found" }, { status: 404 });
    }
    token = resolved.token;
    githubLogin = resolved.githubLogin;
    userId = resolved.githubId;
    appUserId = userRow.id;
  } else if (parsed.accountId) {
    userId = parsed.accountId;
  }

  try {
    if (!appUserId && session.githubId) {
      const userRow = await resolveAppUser(
        session.githubId,
        session.githubLogin
      );
      appUserId = userRow?.id ?? null;
    }
    const settings = await loadStreakSettings(appUserId, browserTimeZone);
    if (!settings) {
      return Response.json({ error: "Invalid timezone" }, { status: 400 });
    }
    const data = await fetchWeeklySummaryForAccount(
      token,
      githubLogin,
      userId,
      bypass,
      weekWindow(now, settings.timeZone),
      parsed.orgName
    );
    const streak = await currentStreak(
      settings,
      [{ githubLogin, token, userId }],
      bypass,
      parsed.orgName
    );
    return Response.json({ ...data, streak });
  } catch (e) {
    const githubLimit = githubRateLimitResponse(e);
    if (githubLimit) return githubLimit;

    if (e instanceof GitHubAuthError) return githubAuthErrorResponse();
    return Response.json({ error: "GitHub API error" }, { status: 502 });
  }
}
