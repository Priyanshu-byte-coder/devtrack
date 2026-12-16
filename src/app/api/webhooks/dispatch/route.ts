import {
  githubRateLimitResponse,
  throwIfGitHubRateLimited,
} from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { NextResponse } from "next/server";
import { getSessionWithToken } from "@/lib/get-session-token";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { GITHUB_API } from "@/lib/github";
import { dispatchToAllWebhooks } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

interface MetricsData {
  commits: number;
  prsOpened: number;
  prsMerged: number;
  activeDays: number;
}

// GitHub search returns at most 1000 results, 100 per page.
const MAX_SEARCH_PAGES = 10;

/**
 * One page of a GitHub search. A failed or incomplete search throws: the
 * summary is posted to the user's own webhooks, so sending zeros or a partial
 * count as if it were real is worse than sending nothing.
 */
async function searchPage<T>(
  path: "commits" | "issues",
  query: string,
  token: string,
  page: number
): Promise<{ total_count: number; items: T[] }> {
  const params = new URLSearchParams({
    q: query,
    per_page: "100",
    ...(page > 1 ? { page: String(page) } : {}),
  });
  const res = await githubRequest(`${GITHUB_API}/search/${path}?${params}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throwIfGitHubRateLimited(res);
    throw new Error(`GitHub ${path} search failed with ${res.status}`);
  }
  const data = (await res.json()) as {
    total_count?: number;
    incomplete_results?: boolean;
    items?: T[];
  };
  if (data.incomplete_results || !Array.isArray(data.items))
    throw new Error(`GitHub ${path} search was incomplete`);
  return { total_count: data.total_count ?? 0, items: data.items };
}

async function getUserMetrics(
  githubLogin: string,
  token: string,
  days: number
): Promise<MetricsData> {
  const until = new Date();
  const since = new Date(until.getTime() - days * 24 * 60 * 60 * 1000);
  const range = `${since.toISOString()}..${until.toISOString()}`;

  const commitQuery = `author:${githubLogin} author-date:${range}`;
  const activeDaysSet = new Set<string>();
  let commits = 0;
  for (let page = 1; page <= MAX_SEARCH_PAGES; page++) {
    const result = await searchPage<{ commit: { author: { date: string } } }>(
      "commits",
      commitQuery,
      token,
      page
    );
    commits = result.total_count;
    for (const item of result.items)
      activeDaysSet.add(item.commit.author.date.slice(0, 10));
    if (result.items.length < 100 || page * 100 >= commits) break;
  }

  const prs = await searchPage<{
    state: string;
    pull_request?: { merged_at?: string | null };
  }>("issues", `type:pr author:${githubLogin} created:${range}`, token, 1);

  let prsOpened = 0;
  let prsMerged = 0;
  for (const item of prs.items) {
    if (item.state === "closed" && item.pull_request?.merged_at) {
      prsMerged++;
    } else {
      prsOpened++;
    }
  }

  return {
    commits,
    prsOpened,
    prsMerged,
    activeDays: activeDaysSet.size,
  };
}

async function dispatchEventForUser(
  userId: string,
  githubLogin: string,
  accessToken: string,
  event: string,
  days: number
): Promise<void> {
  const metrics = await getUserMetrics(githubLogin, accessToken, days);

  await dispatchToAllWebhooks(userId, event, {
    timestamp: new Date().toISOString(),
    period: days === 1 ? "daily" : "weekly",
    metrics: {
      commits: metrics.commits,
      prsOpened: metrics.prsOpened,
      prsMerged: metrics.prsMerged,
      activeDays: metrics.activeDays,
    },
  });
}

export async function GET(req: Request) {
  const sessionData = await getSessionWithToken();

  if (
    !sessionData ||
    !sessionData.session.githubId ||
    !sessionData.session.githubLogin
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const session = sessionData.session;
  const accessToken = sessionData.accessToken;
  const githubLogin = session.githubLogin as string;
  const githubId = session.githubId as string;

  const user = await resolveAppUser(githubId, githubLogin);
  if (!user)
    return NextResponse.json({ error: "User not found" }, { status: 404 });

  const { searchParams } = new URL(req.url);
  const period = searchParams.get("period") || "daily";

  try {
    if (period === "daily") {
      await dispatchEventForUser(
        user.id,
        githubLogin,
        accessToken,
        "daily.summary",
        1
      );
    } else if (period === "weekly") {
      await dispatchEventForUser(
        user.id,
        githubLogin,
        accessToken,
        "weekly.summary",
        7
      );
    } else {
      return NextResponse.json(
        { error: "Invalid period. Use 'daily' or 'weekly'" },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      event: period === "daily" ? "daily.summary" : "weekly.summary",
      message: "Summary webhook dispatched",
    });
  } catch (err) {
    const githubLimit = githubRateLimitResponse(err);
    if (githubLimit) return githubLimit;

    console.error("Failed to dispatch summary:", err);
    return NextResponse.json(
      { error: "Failed to dispatch summary" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const authHeader = req.headers.get("authorization");
  const expectedToken = process.env.WEBHOOK_DISPATCH_SECRET;

  if (!expectedToken || authHeader !== `Bearer ${expectedToken}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const { event, userId, githubLogin, accessToken } = body;

  if (
    !event ||
    !["daily.summary", "weekly.summary", "metrics.updated"].includes(event)
  ) {
    return NextResponse.json({ error: "Invalid event type" }, { status: 400 });
  }

  if (!userId || !githubLogin || !accessToken) {
    return NextResponse.json(
      { error: "Missing required fields: userId, githubLogin, accessToken" },
      { status: 400 }
    );
  }

  const days = event === "daily.summary" ? 1 : 7;

  try {
    await dispatchEventForUser(userId, githubLogin, accessToken, event, days);

    return NextResponse.json({
      success: true,
      event,
      dispatched: 1,
    });
  } catch (err) {
    const githubLimit = githubRateLimitResponse(err);
    if (githubLimit) return githubLimit;

    console.error("Failed to dispatch:", err);
    return NextResponse.json(
      { error: "Failed to dispatch webhook" },
      { status: 500 }
    );
  }
}
