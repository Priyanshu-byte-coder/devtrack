import "server-only";
import {
  GitHubRateLimitError,
  throwIfGitHubRateLimited,
} from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { createGoalActivityCounter } from "@/lib/goals-sync";
import { supabaseAdmin } from "@/lib/supabase";
import { calculateStreakFromDates } from "@/lib/streak";
import { fetchStreakDays, loadStreakSettings } from "@/lib/streak-data";

const SYNC_CATEGORIES = ["commits", "streak", "projects"] as const;
type SyncCategory = (typeof SYNC_CATEGORIES)[number];
const COMMITS_WINDOW_MS = 365 * 86_400_000;

export interface MilestoneSyncResult {
  updated: number;
  skipped: number;
  skippedReasons: Record<string, string>;
}

interface ProjectsResponse {
  data?: {
    user?: {
      repositories?: { totalCount?: number };
      repositoriesContributedTo?: { totalCount?: number };
    } | null;
  } | null;
  errors?: Array<{ type?: string; message?: string }>;
}

// Owned repositories plus repositories the user contributed to, excluding
// their own from the second connection so a repository is never counted twice.
const PROJECTS_QUERY = `
  query MilestoneProjects($login: String!) {
    user(login: $login) {
      repositories(ownerAffiliations: OWNER, first: 0) { totalCount }
      repositoriesContributedTo(
        first: 0
        includeUserRepositories: false
        contributionTypes: [COMMIT, PULL_REQUEST, REPOSITORY]
      ) { totalCount }
    }
  }
`;

async function fetchProjectsCount(
  login: string,
  token: string
): Promise<number> {
  const response = await githubRequest("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: PROJECTS_QUERY, variables: { login } }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throwIfGitHubRateLimited(response);
    throw new Error("GitHub projects count unavailable");
  }
  const json = (await response.json()) as ProjectsResponse;
  if (json.errors?.some((error) => error.type === "RATE_LIMITED")) {
    throw new GitHubRateLimitError(null);
  }
  if (json.errors?.length) {
    throw new Error("GitHub returned incomplete project counts");
  }

  const owned = json.data?.user?.repositories?.totalCount;
  const contributed = json.data?.user?.repositoriesContributedTo?.totalCount;
  if (
    !Number.isSafeInteger(owned) ||
    owned! < 0 ||
    !Number.isSafeInteger(contributed) ||
    contributed! < 0
  ) {
    throw new Error("GitHub returned incomplete project counts");
  }
  return owned! + contributed!;
}

type ActivityCounter = ReturnType<typeof createGoalActivityCounter>;

async function fetchCategoryValue(
  category: SyncCategory,
  userId: string,
  login: string,
  token: string,
  countActivity: ActivityCounter,
  now: Date
): Promise<number> {
  if (category === "commits") {
    const start = new Date(now.getTime() - COMMITS_WINDOW_MS).toISOString();
    return countActivity(
      { id: "milestone-commits", unit: "commits", repo: null },
      start,
      now.toISOString()
    );
  }
  if (category === "streak") {
    const settings = await loadStreakSettings(userId, null);
    if (!settings) throw new Error("Streak timezone unavailable");
    const days = await fetchStreakDays(
      login,
      token,
      { bypass: true, userId },
      settings.timeZone
    );
    if (!days.complete) {
      throw new Error(days.partialReason ?? "GitHub streak days incomplete");
    }
    return calculateStreakFromDates(
      days,
      settings.freezeDates,
      settings.timeZone
    ).longest;
  }
  return fetchProjectsCount(login, token);
}

/** Refresh opt-in milestones from GitHub without ever writing partial or zeroed progress. */
export async function syncMilestonesForUser(
  userId: string,
  login: string,
  token: string
): Promise<MilestoneSyncResult> {
  const { data: milestones, error } = await supabaseAdmin
    .from("milestones")
    .select("id, category, target_value, current_value, auto_sync")
    .eq("user_id", userId)
    .eq("auto_sync", true)
    .in("category", [...SYNC_CATEGORIES]);
  if (error) throw new Error("Failed to fetch milestones");

  const rows = milestones ?? [];
  if (rows.length === 0) return { updated: 0, skipped: 0, skippedReasons: {} };

  const now = new Date();
  const countActivity = createGoalActivityCounter(
    login,
    token,
    AbortSignal.timeout(20_000)
  );
  const computed = new Map<SyncCategory, number>();
  const categoryErrors = new Map<SyncCategory, string>();
  const needed = new Set(
    rows.map((milestone) => milestone.category as SyncCategory)
  );

  // Fetch and validate every category before persisting anything, so a rate
  // limit in a later category cannot leave a partial sync behind.
  for (const category of needed) {
    try {
      computed.set(
        category,
        await fetchCategoryValue(
          category,
          userId,
          login,
          token,
          countActivity,
          now
        )
      );
    } catch (error) {
      if (error instanceof GitHubRateLimitError) throw error;
      categoryErrors.set(
        category,
        error instanceof Error ? error.message : "GitHub data unavailable"
      );
    }
  }

  const lastSyncedAt = new Date().toISOString();
  let updated = 0;
  let skipped = 0;
  const skippedReasons: Record<string, string> = {};

  for (const milestone of rows) {
    const category = milestone.category as SyncCategory;
    const value = computed.get(category);
    if (value === undefined) {
      skipped += 1;
      skippedReasons[milestone.id] =
        categoryErrors.get(category) ?? "GitHub data unavailable";
      continue;
    }

    // Rolling lookback windows can shrink; achieved progress must never regress.
    const nextValue = Math.min(
      Math.max(milestone.current_value, value),
      milestone.target_value
    );
    const { data, error: updateError } = await supabaseAdmin
      .from("milestones")
      .update({ current_value: nextValue, last_synced_at: lastSyncedAt })
      .eq("id", milestone.id)
      .eq("user_id", userId)
      .select("id");
    if (updateError || !data?.length) {
      skipped += 1;
      skippedReasons[milestone.id] = "Failed to update milestone";
      continue;
    }
    updated += data.length;
  }

  return { updated, skipped, skippedReasons };
}
