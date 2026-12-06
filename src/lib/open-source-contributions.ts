import { githubRequest } from "@/lib/github-request";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";
import { resolveServerGitHubToken } from "@/lib/github-app";
import { getUserByUsername, supabaseAdmin } from "@/lib/supabase";

const GITHUB_API = "https://api.github.com";
const MIN_STARS = 1000;
const MAX_SEARCH_RESULTS = 1000;
const SEARCH_PER_PAGE = 100;

export type OwnerType = "Organization" | "User";

export interface OpenSourcePrInput {
  owner: string;
  ownerType: OwnerType;
  repo: string; // "owner/name"
  stars: number;
  isPrivate: boolean;
  isFork: boolean;
  isArchived: boolean;
  mergedAt: string | null;
  mergedBy: string | null;
}

export interface OpenSourceContributionRow {
  user_id: string;
  owner: string;
  owner_type: OwnerType;
  repo: string;
  stars: number;
  merged_prs: number;
  first_merged_at: string;
  last_merged_at: string;
  synced_at: string;
}

export interface OpenSourceRepoSummary {
  repo: string;
  stars: number;
  mergedPrs: number;
  firstMergedAt: string;
  lastMergedAt: string;
}

export interface OpenSourceOwnerSummary {
  owner: string;
  ownerType: OwnerType;
  avatarUrl: string;
  totalMergedPrs: number;
  maxStars: number;
  repos: OpenSourceRepoSummary[];
}

/**
 * Filter and aggregate merged PRs into public 1,000+ star repos not owned
 * by `login` and not self-merged.
 */
export function aggregateOpenSourceContributions(
  userId: string,
  login: string,
  prs: OpenSourcePrInput[],
  now: Date = new Date()
): OpenSourceContributionRow[] {
  const loginLower = login.toLowerCase();
  const syncedAt = now.toISOString();
  const byRepo = new Map<string, OpenSourceContributionRow>();

  for (const pr of prs) {
    if (pr.isPrivate || pr.isFork || pr.isArchived) continue;
    if (pr.stars < MIN_STARS) continue;
    if (!pr.mergedAt) continue;
    if (pr.owner.toLowerCase() === loginLower) continue;
    if (pr.mergedBy && pr.mergedBy.toLowerCase() === loginLower) continue;

    const existing = byRepo.get(pr.repo);
    if (!existing) {
      byRepo.set(pr.repo, {
        user_id: userId,
        owner: pr.owner,
        owner_type: pr.ownerType,
        repo: pr.repo,
        stars: pr.stars,
        merged_prs: 1,
        first_merged_at: pr.mergedAt,
        last_merged_at: pr.mergedAt,
        synced_at: syncedAt,
      });
    } else {
      existing.merged_prs += 1;
      if (pr.stars > existing.stars) existing.stars = pr.stars;
      if (pr.mergedAt < existing.first_merged_at) {
        existing.first_merged_at = pr.mergedAt;
      }
      if (pr.mergedAt > existing.last_merged_at) {
        existing.last_merged_at = pr.mergedAt;
      }
    }
  }

  return Array.from(byRepo.values()).sort((a, b) => b.stars - a.stars);
}

/**
 * Group stored contribution rows by repository owner, sorted by maxStars desc.
 */
export function groupContributionsByOwner(
  rows: Array<{
    owner: string;
    owner_type: string;
    repo: string;
    stars: number;
    merged_prs: number;
    first_merged_at: string;
    last_merged_at: string;
  }>
): OpenSourceOwnerSummary[] {
  const byOwner = new Map<string, OpenSourceOwnerSummary>();

  for (const row of rows) {
    const ownerType: OwnerType =
      row.owner_type === "User" ? "User" : "Organization";
    const repoSummary: OpenSourceRepoSummary = {
      repo: row.repo,
      stars: row.stars,
      mergedPrs: row.merged_prs,
      firstMergedAt: row.first_merged_at,
      lastMergedAt: row.last_merged_at,
    };

    const existing = byOwner.get(row.owner);
    if (!existing) {
      byOwner.set(row.owner, {
        owner: row.owner,
        ownerType,
        avatarUrl: `https://avatars.githubusercontent.com/${encodeURIComponent(row.owner)}`,
        totalMergedPrs: row.merged_prs,
        maxStars: row.stars,
        repos: [repoSummary],
      });
    } else {
      existing.totalMergedPrs += row.merged_prs;
      if (row.stars > existing.maxStars) existing.maxStars = row.stars;
      existing.repos.push(repoSummary);
    }
  }

  return Array.from(byOwner.values()).sort((a, b) => b.maxStars - a.maxStars);
}

interface SearchIssueItem {
  number: number;
  repository_url: string;
}

function parseRepoFromUrl(repositoryUrl: string): {
  owner: string;
  name: string;
  fullName: string;
} | null {
  const parts = repositoryUrl.split("/repos/")[1]?.split("/");
  if (!parts || parts.length < 2) return null;
  const [owner, name] = parts;
  if (!owner || !name) return null;
  return { owner, name, fullName: `${owner}/${name}` };
}

async function fetchMergedPrRefs(
  login: string,
  token: string
): Promise<Array<{ owner: string; name: string; fullName: string; number: number }>> {
  const refs: Array<{
    owner: string;
    name: string;
    fullName: string;
    number: number;
  }> = [];
  const q = `type:pr is:merged author:${login} -user:${login}`;
  const maxPages = Math.ceil(MAX_SEARCH_RESULTS / SEARCH_PER_PAGE);

  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams({
      q,
      per_page: String(SEARCH_PER_PAGE),
      page: String(page),
    });
    const res = await githubRequest(`${GITHUB_API}/search/issues?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) break;

    const data = (await res.json()) as {
      total_count?: number;
      items?: SearchIssueItem[];
    };
    const items = data.items ?? [];
    for (const item of items) {
      const parsed = parseRepoFromUrl(item.repository_url);
      if (parsed) {
        refs.push({ ...parsed, number: item.number });
      }
    }
    if (
      items.length < SEARCH_PER_PAGE ||
      refs.length >= MAX_SEARCH_RESULTS ||
      (typeof data.total_count === "number" &&
        page * SEARCH_PER_PAGE >= data.total_count)
    ) {
      break;
    }
  }

  return refs;
}

async function fetchRepoAndPrMetadata(
  refs: Array<{ owner: string; name: string; fullName: string; number: number }>,
  token: string
): Promise<OpenSourcePrInput[]> {
  if (refs.length === 0) return [];

  const byRepo = new Map<
    string,
    { owner: string; name: string; numbers: number[] }
  >();
  for (const ref of refs) {
    const entry = byRepo.get(ref.fullName);
    if (entry) {
      entry.numbers.push(ref.number);
    } else {
      byRepo.set(ref.fullName, {
        owner: ref.owner,
        name: ref.name,
        numbers: [ref.number],
      });
    }
  }

  const repoEntries = Array.from(byRepo.entries());
  const repoFields = repoEntries
    .map(([, info], rIdx) => {
      const prFields = info.numbers
        .map(
          (num, pIdx) =>
            `pr${pIdx}: pullRequest(number: ${num}) { mergedAt mergedBy { login } }`
        )
        .join(" ");
      return `r${rIdx}: repository(owner: ${JSON.stringify(
        info.owner
      )}, name: ${JSON.stringify(info.name)}) {
        isPrivate
        isFork
        isArchived
        stargazerCount
        owner { login __typename }
        ${prFields}
      }`;
    })
    .join("\n");

  const query = `query { ${repoFields} }`;
  const res = await githubRequest(`${GITHUB_API}/graphql`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
    cache: "no-store",
  });
  if (!res.ok) return [];

  const payload = (await res.json()) as {
    data?: Record<
      string,
      {
        isPrivate: boolean;
        isFork: boolean;
        isArchived: boolean;
        stargazerCount: number;
        owner: { login: string; __typename: string };
        [key: string]: unknown;
      } | null
    >;
  };

  const results: OpenSourcePrInput[] = [];
  repoEntries.forEach(([fullName, info], rIdx) => {
    const repoNode = payload.data?.[`r${rIdx}`];
    if (!repoNode) return;
    const ownerType: OwnerType =
      repoNode.owner.__typename === "User" ? "User" : "Organization";

    info.numbers.forEach((_, pIdx) => {
      const prNode = repoNode[`pr${pIdx}`] as
        | { mergedAt: string | null; mergedBy: { login: string } | null }
        | null
        | undefined;
      if (!prNode) return;
      results.push({
        owner: repoNode.owner.login,
        ownerType,
        repo: fullName,
        stars: repoNode.stargazerCount,
        isPrivate: repoNode.isPrivate,
        isFork: repoNode.isFork,
        isArchived: repoNode.isArchived,
        mergedAt: prNode.mergedAt,
        mergedBy: prNode.mergedBy?.login ?? null,
      });
    });
  });

  return results;
}

export async function syncOpenSourceContributionsForUser(
  user: { id: string; github_login: string },
  token: string,
  now: Date = new Date()
): Promise<number> {
  const refs = await fetchMergedPrRefs(user.github_login, token);
  const prs = await fetchRepoAndPrMetadata(refs, token);
  const rows = aggregateOpenSourceContributions(
    user.id,
    user.github_login,
    prs,
    now
  );

  const { error: deleteErr } = await supabaseAdmin
    .from("open_source_contributions")
    .delete()
    .eq("user_id", user.id);
  if (deleteErr) {
    throw new Error(
      `Failed to clear open_source_contributions for ${user.id}: ${deleteErr.message}`
    );
  }

  if (rows.length > 0) {
    const { error: insertErr } = await supabaseAdmin
      .from("open_source_contributions")
      .insert(rows);
    if (insertErr) {
      throw new Error(
        `Failed to insert open_source_contributions for ${user.id}: ${insertErr.message}`
      );
    }
  }

  return rows.length;
}

const DEFAULT_SYNC_BATCH_SIZE = 25;

export async function syncAllMembersOpenSourceContributions(
  now: Date = new Date(),
  batchSize: number = DEFAULT_SYNC_BATCH_SIZE
): Promise<{ syncedUsers: number; failedUsers: number }> {
  const usersTable = supabaseAdmin.from("users");
  if (typeof usersTable?.select !== "function") {
    return { syncedUsers: 0, failedUsers: 0 };
  }
  const { data: users, error } = await usersTable
    .select("id, github_login")
    .eq("is_public", true);
  if (error || !users) {
    console.error("[open-source-sync] failed to list users:", error?.message);
    return { syncedUsers: 0, failedUsers: 0 };
  }

  // Find each member's latest synced_at so never-synced members run first,
  // followed by the oldest synced_at.
  const lastSyncedByUser = new Map<string, string>();
  const contribTable = supabaseAdmin.from("open_source_contributions");
  if (typeof contribTable?.select === "function") {
    const { data: syncRows } = await contribTable.select(
      "user_id, synced_at"
    );
    for (const row of syncRows ?? []) {
      const prev = lastSyncedByUser.get(row.user_id);
      if (!prev || row.synced_at > prev) {
        lastSyncedByUser.set(row.user_id, row.synced_at);
      }
    }
  }

  const orderedUsers = [...users]
    .filter((u) => Boolean(u.github_login))
    .sort((a, b) => {
      const aSync = lastSyncedByUser.get(a.id);
      const bSync = lastSyncedByUser.get(b.id);
      if (!aSync && !bSync) return 0;
      if (!aSync) return -1;
      if (!bSync) return 1;
      return aSync.localeCompare(bSync);
    })
    .slice(0, batchSize);

  let syncedUsers = 0;
  let failedUsers = 0;

  for (const user of orderedUsers) {
    if (!user.github_login) continue;
    try {
      const token = await resolveServerGitHubToken();
      if (!token) continue;
      await syncOpenSourceContributionsForUser(
        { id: user.id, github_login: user.github_login },
        token,
        now
      );
      syncedUsers += 1;
    } catch (err) {
      if (err instanceof GitHubRateLimitError) {
        console.warn(
          "[open-source-sync] rate limited, stopping batch early:",
          err.message
        );
        break;
      }
      failedUsers += 1;
      console.error(
        `[open-source-sync] failed for user ${user.github_login}:`,
        err
      );
    }
  }

  return { syncedUsers, failedUsers };
}

export async function getOpenSourceContributionsForUser(login: string): Promise<{
  isMember: boolean;
  hidden: boolean;
  owners: OpenSourceOwnerSummary[];
}> {
  const user = await getUserByUsername(login);
  if (!user) {
    return { isMember: false, hidden: false, owners: [] };
  }

  const widgets = (user as { public_widgets?: Record<string, boolean> })
    .public_widgets;
  if (widgets && widgets.opensource === false) {
    return { isMember: true, hidden: true, owners: [] };
  }

  const { data, error } = await supabaseAdmin
    .from("open_source_contributions")
    .select(
      "owner, owner_type, repo, stars, merged_prs, first_merged_at, last_merged_at"
    )
    .eq("user_id", user.id)
    .order("stars", { ascending: false });

  if (error || !data) {
    return { isMember: true, hidden: false, owners: [] };
  }

  return {
    isMember: true,
    hidden: false,
    owners: groupContributionsByOwner(data),
  };
}
