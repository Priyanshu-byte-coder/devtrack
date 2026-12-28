export interface RepoLanguage {
  name: string;
  bytes: number;
  percentage: number;
}

export interface RepoSummary {
  name: string;
  commits: number;
  description: string | null;
  url: string;
  languages?: RepoLanguage[];
}

export interface RepoResponse {
  repos: RepoSummary[];
  days: number;
  complete?: boolean;
  sampledCommits?: number;
  // Every repo committed to in the window; `repos` holds only the top 6.
  totalRepos?: number;
  // Repos in that count owned by another user or an organization.
  externalRepos?: number;
  partialReason?: string;
}

export interface AccountRepoDetails extends RepoResponse {
  // Internal summaries include every repository, not just the public top six.
  repos: RepoSummary[];
  /**
   * Full list of committed `owner/name` repos before top-6 truncation.
   * Stored in metrics cache for combined multi-account deduplication and
   * stripped before returning HTTP responses.
   */
  repoNames?: string[];
}

function normalizeRepoName(name: string): string {
  return name.trim().toLowerCase();
}

function normalizeLogins(ownLogins: string | readonly string[]): Set<string> {
  const logins = typeof ownLogins === "string" ? [ownLogins] : ownLogins;
  return new Set(
    logins.map((login) => login.trim().toLowerCase()).filter(Boolean)
  );
}

/**
 * Sums commit counts across per-account repository summaries, deduplicating
 * shared repositories (case-insensitively) and ordering by total commits desc.
 */
export function rankRepoCommits(
  lists: ReadonlyArray<ReadonlyArray<RepoSummary>>
): { repo: RepoSummary; accountIndex: number }[] {
  const map = new Map<
    string,
    { repo: RepoSummary; accountIndex: number; best: number }
  >();

  for (const [accountIndex, repos] of lists.entries()) {
    for (const repo of repos) {
      const key = normalizeRepoName(repo.name);
      if (!key) continue;
      const existing = map.get(key);
      const isBest = !existing || repo.commits > existing.best;
      map.set(key, {
        repo: {
          name: existing?.repo.name ?? repo.name,
          commits: (existing?.repo.commits ?? 0) + repo.commits,
          description: existing?.repo.description ?? repo.description,
          url: existing?.repo.url ?? repo.url,
          languages: existing?.repo.languages ?? repo.languages,
        },
        accountIndex: isBest ? accountIndex : existing.accountIndex,
        best: isBest ? repo.commits : existing.best,
      });
    }
  }

  return (
    Array.from(map.values())
      // Keep the cutoff deterministic even when account or commit order changes.
      .sort(
        (x, y) =>
          y.repo.commits - x.repo.commits ||
          normalizeRepoName(x.repo.name).localeCompare(
            normalizeRepoName(y.repo.name)
          )
      )
      .map(({ repo, accountIndex }) => ({ repo, accountIndex }))
  );
}

export function mergeRepoCommits(
  lists: ReadonlyArray<ReadonlyArray<RepoSummary>>
): RepoSummary[] {
  return rankRepoCommits(lists).map(({ repo }) => repo);
}

/**
 * Counts unique repositories (`owner/name`) not owned by any login in
 * `ownLogins`. GitHub logins and repo names are compared case-insensitively.
 */
export function countExternalRepos(
  repoNames: readonly string[],
  ownLogins: string | readonly string[]
): number {
  const logins = normalizeLogins(ownLogins);
  const uniqueExternalRepos = new Set<string>();

  for (const name of repoNames) {
    const normalized = normalizeRepoName(name);
    if (!normalized) continue;
    const owner = normalized.split("/")[0] ?? "";
    if (!owner || logins.has(owner)) continue;
    uniqueExternalRepos.add(normalized);
  }

  return uniqueExternalRepos.size;
}

/**
 * Strips internal cache-only fields from `AccountRepoDetails` before
 * serializing a public `/api/metrics/repos` response.
 */
export function toPublicRepoResponse(
  details: AccountRepoDetails
): RepoResponse {
  return {
    repos: mergeRepoCommits([details.repos]).slice(0, 6),
    days: details.days,
    ...(details.complete !== undefined ? { complete: details.complete } : {}),
    ...(details.sampledCommits !== undefined
      ? { sampledCommits: details.sampledCommits }
      : {}),
    ...(details.totalRepos !== undefined
      ? { totalRepos: details.totalRepos }
      : {}),
    ...(details.externalRepos !== undefined
      ? { externalRepos: details.externalRepos }
      : {}),
    ...(details.partialReason ? { partialReason: details.partialReason } : {}),
  };
}

/**
 * Aggregates settled per-account repository metrics for `?accountId=combined`.
 * Preserves completeness metadata, sums sampled commits, deduplicates shared
 * repositories across linked accounts, and evaluates `externalRepos` against
 * every linked account login rather than treating sibling linked accounts as
 * external contributors.
 */
export function combineRepoMetrics(
  results: ReadonlyArray<PromiseSettledResult<AccountRepoDetails>>,
  ownLogins: readonly string[]
): RepoResponse | null {
  const fulfilled = results
    .filter(
      (result): result is PromiseFulfilledResult<AccountRepoDetails> =>
        result.status === "fulfilled"
    )
    .map((result) => result.value);

  if (fulfilled.length === 0) {
    return null;
  }

  const days = fulfilled[0].days;
  const repos = mergeRepoCommits(fulfilled.map((entry) => entry.repos)).slice(
    0,
    6
  );
  // A rejected account contributed nothing, so the combined view can only be
  // complete when every linked account settled successfully. Without this the
  // merged response reports `complete: true` while silently missing a whole
  // account, and downstream AI insights treat it as full data.
  const failedAccounts = results.length - fulfilled.length;
  const complete =
    failedAccounts === 0 &&
    fulfilled.every((entry) => entry.complete !== false);
  const partialReason =
    (failedAccounts > 0
      ? `Failed to fetch repository data for ${failedAccounts} linked account(s).`
      : undefined) ??
    fulfilled.find((entry) => entry.complete === false && entry.partialReason)
      ?.partialReason ??
    fulfilled.find((entry) => Boolean(entry.partialReason))?.partialReason;

  const sampledCommits = fulfilled.reduce(
    (sum, entry) =>
      sum +
      (typeof entry.sampledCommits === "number"
        ? entry.sampledCommits
        : entry.repos.reduce((repoSum, repo) => repoSum + repo.commits, 0)),
    0
  );

  const knownRepoNames = new Set<string>();
  let unenumeratedTotal = 0;
  let unenumeratedExternal = 0;

  for (const entry of fulfilled) {
    if (Array.isArray(entry.repoNames)) {
      for (const name of entry.repoNames) {
        const normalized = normalizeRepoName(name);
        if (normalized) knownRepoNames.add(normalized);
      }
      continue;
    }

    const visibleNames = entry.repos
      .map((repo) => normalizeRepoName(repo.name))
      .filter(Boolean);
    for (const name of visibleNames) {
      knownRepoNames.add(name);
    }

    if (
      typeof entry.totalRepos === "number" &&
      entry.totalRepos > visibleNames.length
    ) {
      const tailTotal = entry.totalRepos - visibleNames.length;
      unenumeratedTotal += tailTotal;
      if (typeof entry.externalRepos === "number") {
        const visibleExternal = countExternalRepos(visibleNames, ownLogins);
        unenumeratedExternal += Math.min(
          tailTotal,
          Math.max(0, entry.externalRepos - visibleExternal)
        );
      }
    }
  }

  const knownRepoList = Array.from(knownRepoNames);
  const totalRepos = knownRepoList.length + unenumeratedTotal;
  const externalRepos =
    countExternalRepos(knownRepoList, ownLogins) + unenumeratedExternal;

  return {
    repos,
    days,
    complete,
    sampledCommits,
    totalRepos,
    externalRepos,
    ...(partialReason ? { partialReason } : {}),
  };
}
