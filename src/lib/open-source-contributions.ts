import { githubRequest } from "@/lib/github-request";
import {
  GitHubRateLimitError,
  throwIfGitHubRateLimited,
} from "@/lib/github-rate-limit";
import { resolveServerGitHubToken } from "@/lib/github-app";
import { getUserByUsername, supabaseAdmin } from "@/lib/supabase";

const GITHUB_API = "https://api.github.com";
const MIN_STARS = 1000;
const MAX_SEARCH_RESULTS = 1000;
const SEARCH_PER_PAGE = 100;
const MAX_GRAPHQL_REPOS_PER_BATCH = 20;
const MAX_GRAPHQL_PRS_PER_BATCH = 50;
const STALE_DELETE_CHUNK_SIZE = 100;
const MAX_REPO_META_PER_BATCH = 50;
const MERGED_LABEL = "merged";
/**
 * Extra time the landed-PR check may run past the cron budget for a member
 * whose sync already started, kept under Netlify's 30s edge timeout.
 */
const LANDED_PASS_GRACE_MS = 5_000;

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

interface PrRef {
  owner: string;
  name: string;
  fullName: string;
  number: number;
}

interface SearchPrRef extends PrRef {
  /** Label names from the Search item, used by the bot-landed check. */
  labels: string[];
}

interface RepoPrChunk {
  fullName: string;
  owner: string;
  name: string;
  numbers: number[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

function parseLabelNames(labels: unknown): string[] {
  if (!Array.isArray(labels)) return [];
  const names: string[] = [];
  for (const label of labels) {
    if (isPlainObject(label) && typeof label.name === "string") {
      names.push(label.name);
    }
  }
  return names;
}

async function searchPrRefs(
  q: string,
  token: string,
  shouldStop: () => boolean = () => false
): Promise<SearchPrRef[]> {
  const refs: SearchPrRef[] = [];
  const seen = new Set<string>();
  const maxPages = Math.ceil(MAX_SEARCH_RESULTS / SEARCH_PER_PAGE);

  for (let page = 1; page <= maxPages; page++) {
    if (page > 1 && shouldStop()) break;
    const params = new URLSearchParams({
      q,
      per_page: String(SEARCH_PER_PAGE),
      page: String(page),
    });
    const res = await githubRequest(`${GITHUB_API}/search/issues?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) {
      throwIfGitHubRateLimited(res);
      throw new Error(`GitHub Search API error: ${res.status}`);
    }

    const data: unknown = await res.json();
    if (!isPlainObject(data)) {
      throw new Error("Invalid GitHub Search response");
    }
    const totalCount = data.total_count;
    const incompleteResults = data.incomplete_results;
    const items = data.items;

    if (
      !Array.isArray(items) ||
      typeof totalCount !== "number" ||
      !Number.isSafeInteger(totalCount) ||
      totalCount < 0 ||
      (incompleteResults !== undefined &&
        typeof incompleteResults !== "boolean")
    ) {
      throw new Error("Invalid GitHub Search response");
    }
    if (incompleteResults) {
      throw new Error("GitHub Search returned incomplete results");
    }
    if ((page - 1) * SEARCH_PER_PAGE < totalCount && items.length === 0) {
      throw new Error(
        "GitHub Search returned empty items while results remained"
      );
    }

    for (const item of items) {
      if (
        !isPlainObject(item) ||
        typeof item.number !== "number" ||
        !Number.isSafeInteger(item.number) ||
        item.number <= 0 ||
        typeof item.repository_url !== "string"
      ) {
        throw new Error("Invalid GitHub Search item");
      }
      const parsed = parseRepoFromUrl(item.repository_url);
      if (!parsed) {
        throw new Error("Invalid repository_url in GitHub Search item");
      }
      const dedupeKey = `${parsed.fullName.toLowerCase()}#${item.number}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        refs.push({
          ...parsed,
          number: item.number,
          labels: parseLabelNames(item.labels),
        });
      }
    }

    if (
      items.length < SEARCH_PER_PAGE ||
      refs.length >= MAX_SEARCH_RESULTS ||
      page * SEARCH_PER_PAGE >= totalCount
    ) {
      break;
    }
  }

  return refs;
}

function fetchMergedPrRefs(login: string, token: string): Promise<PrRef[]> {
  return searchPrRefs(
    `type:pr is:merged author:${login} -user:${login}`,
    token
  );
}

function buildGraphQLBatches(refs: PrRef[]): RepoPrChunk[][] {
  const byRepo = new Map<
    string,
    { owner: string; name: string; numbers: number[]; seenNumbers: Set<number> }
  >();
  for (const ref of refs) {
    let entry = byRepo.get(ref.fullName);
    if (!entry) {
      entry = {
        owner: ref.owner,
        name: ref.name,
        numbers: [],
        seenNumbers: new Set<number>(),
      };
      byRepo.set(ref.fullName, entry);
    }
    if (!entry.seenNumbers.has(ref.number)) {
      entry.seenNumbers.add(ref.number);
      entry.numbers.push(ref.number);
    }
  }

  // Split repositories with many PRs so one repo cannot create an oversized GraphQL query.
  const chunks: RepoPrChunk[] = [];
  for (const [fullName, info] of byRepo.entries()) {
    for (let i = 0; i < info.numbers.length; i += MAX_GRAPHQL_PRS_PER_BATCH) {
      chunks.push({
        fullName,
        owner: info.owner,
        name: info.name,
        numbers: info.numbers.slice(i, i + MAX_GRAPHQL_PRS_PER_BATCH),
      });
    }
  }

  const batches: RepoPrChunk[][] = [];
  let currentBatch: RepoPrChunk[] = [];
  let currentPrCount = 0;

  for (const chunk of chunks) {
    const exceedsRepoLimit = currentBatch.length >= MAX_GRAPHQL_REPOS_PER_BATCH;
    const exceedsPrLimit =
      currentBatch.length > 0 &&
      currentPrCount + chunk.numbers.length > MAX_GRAPHQL_PRS_PER_BATCH;
    if (exceedsRepoLimit || exceedsPrLimit) {
      batches.push(currentBatch);
      currentBatch = [];
      currentPrCount = 0;
    }
    currentBatch.push(chunk);
    currentPrCount += chunk.numbers.length;
  }
  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  return batches;
}

function isScopedNotFoundError(error: unknown): boolean {
  if (!isPlainObject(error) || error.type !== "NOT_FOUND") return false;
  const path = error.path;
  if (!Array.isArray(path) || path.length === 0 || path.length > 2) {
    return false;
  }
  if (!/^r\d+$/.test(String(path[0]))) return false;
  if (path.length === 2 && !/^pr\d+$/.test(String(path[1]))) return false;
  return true;
}

function validateGraphQLErrors(errors: unknown): void {
  if (errors === undefined) return;
  if (!Array.isArray(errors)) {
    throw new Error("Invalid GitHub GraphQL errors field");
  }
  if (errors.length === 0) return;

  if (errors.some((err) => isPlainObject(err) && err.type === "RATE_LIMITED")) {
    throw new GitHubRateLimitError(null, 60);
  }

  // Deleted, transferred, or private repos/PRs come back as null with scoped NOT_FOUND errors.
  const fatalErrors = errors.filter((err) => !isScopedNotFoundError(err));
  if (fatalErrors.length > 0) {
    const messages = fatalErrors
      .map((err) => {
        if (isPlainObject(err) && typeof err.message === "string") {
          return err.message;
        }
        return "Unknown GraphQL error";
      })
      .join("; ");
    throw new Error(`GitHub GraphQL error: ${messages}`);
  }
}

async function fetchRepoAndPrMetadataBatch(
  batch: RepoPrChunk[],
  token: string
): Promise<OpenSourcePrInput[]> {
  const repoFields = batch
    .map((chunk, rIdx) => {
      const prFields = chunk.numbers
        .map(
          (num, pIdx) =>
            `pr${pIdx}: pullRequest(number: ${num}) { mergedAt mergedBy { login } }`
        )
        .join(" ");
      return `r${rIdx}: repository(owner: ${JSON.stringify(
        chunk.owner
      )}, name: ${JSON.stringify(chunk.name)}) {
        isPrivate
        isFork
        isArchived
        stargazerCount
        owner { login __typename }
        ${prFields}
      }`;
    })
    .join("\n");

  const data = await postGraphQL(`query { ${repoFields} }`, token);

  const results: OpenSourcePrInput[] = [];
  for (let rIdx = 0; rIdx < batch.length; rIdx++) {
    const chunk = batch[rIdx];
    const repoAlias = `r${rIdx}`;
    if (!Object.prototype.hasOwnProperty.call(data, repoAlias)) {
      throw new Error(
        `Missing repository node ${repoAlias} in GitHub GraphQL response`
      );
    }

    const repoNode = data[repoAlias];
    if (repoNode === null) continue;
    if (!isPlainObject(repoNode)) {
      throw new Error(
        `Malformed repository node ${repoAlias} in GitHub GraphQL response`
      );
    }

    const ownerNode = repoNode.owner;
    if (
      typeof repoNode.isPrivate !== "boolean" ||
      typeof repoNode.isFork !== "boolean" ||
      typeof repoNode.isArchived !== "boolean" ||
      typeof repoNode.stargazerCount !== "number" ||
      !Number.isFinite(repoNode.stargazerCount) ||
      !isPlainObject(ownerNode) ||
      typeof ownerNode.login !== "string" ||
      ownerNode.login.length === 0 ||
      (ownerNode.__typename !== "Organization" &&
        ownerNode.__typename !== "User")
    ) {
      throw new Error(
        `Malformed repository node ${repoAlias} in GitHub GraphQL response`
      );
    }

    const ownerType: OwnerType =
      ownerNode.__typename === "User" ? "User" : "Organization";

    for (let pIdx = 0; pIdx < chunk.numbers.length; pIdx++) {
      const prAlias = `pr${pIdx}`;
      if (!Object.prototype.hasOwnProperty.call(repoNode, prAlias)) {
        throw new Error(
          `Missing PR node ${repoAlias}.${prAlias} in GitHub GraphQL response`
        );
      }

      const prNode = repoNode[prAlias];
      if (prNode === null) continue;
      if (!isPlainObject(prNode)) {
        throw new Error(
          `Malformed PR node ${repoAlias}.${prAlias} in GitHub GraphQL response`
        );
      }

      const mergedAt = prNode.mergedAt;
      const mergedBy = prNode.mergedBy;
      if (
        (mergedAt !== null && typeof mergedAt !== "string") ||
        (mergedBy !== null &&
          mergedBy !== undefined &&
          (!isPlainObject(mergedBy) || typeof mergedBy.login !== "string"))
      ) {
        throw new Error(
          `Malformed PR node ${repoAlias}.${prAlias} in GitHub GraphQL response`
        );
      }

      results.push({
        owner: ownerNode.login,
        ownerType,
        repo: chunk.fullName,
        stars: repoNode.stargazerCount,
        isPrivate: repoNode.isPrivate,
        isFork: repoNode.isFork,
        isArchived: repoNode.isArchived,
        mergedAt,
        mergedBy: isPlainObject(mergedBy) ? (mergedBy.login as string) : null,
      });
    }
  }

  return results;
}

async function fetchRepoAndPrMetadata(
  refs: PrRef[],
  token: string
): Promise<OpenSourcePrInput[]> {
  if (refs.length === 0) return [];

  const batches = buildGraphQLBatches(refs);
  const results: OpenSourcePrInput[] = [];
  for (const batch of batches) {
    const batchResults = await fetchRepoAndPrMetadataBatch(batch, token);
    results.push(...batchResults);
  }
  return results;
}

/**
 * What GitHub tells us about a closed, unmerged PR. Some large projects
 * (PyTorch, for one) never press the merge button: a bot lands the commit on
 * the default branch and closes the PR, so GitHub reports `merged: false`.
 */
export interface ClosedPrEvidence {
  state: string;
  merged: boolean;
  closedAt: string | null;
  /** PR author login, when GitHub returns one. */
  authorLogin: string | null;
  /** Actor of the last ClosedEvent (the person or bot who closed the PR). */
  closedBy: string | null;
  /** `__typename` of the last ClosedEvent's closer, or null if none. */
  closerType: string | null;
  /** Logins of the closing commit's author and co-authors. */
  closerCommitAuthors: string[];
  labels: string[];
}

/**
 * A closed, unmerged PR counts as landed when either:
 * (a) the last ClosedEvent was caused by a commit the PR author wrote, or
 * (b) it carries a label named "Merged" and someone other than the author
 *     closed it.
 * A PR the author closed themselves never counts.
 */
export function isBotLandedPr(login: string, pr: ClosedPrEvidence): boolean {
  if (pr.state !== "CLOSED" || pr.merged || !pr.closedAt) return false;
  const me = login.toLowerCase();
  if (pr.authorLogin !== null && pr.authorLogin.toLowerCase() !== me) {
    return false;
  }
  const closer = pr.closedBy?.toLowerCase() ?? null;
  if (closer === me) return false;

  if (
    pr.closerType === "Commit" &&
    pr.closerCommitAuthors.some((author) => author.toLowerCase() === me)
  ) {
    return true;
  }

  return (
    closer !== null &&
    pr.labels.some((label) => label.toLowerCase() === MERGED_LABEL)
  );
}

interface RepoMeta {
  owner: string;
  ownerType: OwnerType;
  stars: number;
  isPrivate: boolean;
  isFork: boolean;
  isArchived: boolean;
}

function isEligibleRepo(meta: RepoMeta, login: string): boolean {
  return (
    !meta.isPrivate &&
    !meta.isFork &&
    !meta.isArchived &&
    meta.stars >= MIN_STARS &&
    meta.owner.toLowerCase() !== login.toLowerCase()
  );
}

async function postGraphQL(
  query: string,
  token: string
): Promise<Record<string, unknown>> {
  const res = await githubRequest(`${GITHUB_API}/graphql`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
    cache: "no-store",
  });
  if (!res.ok) {
    throwIfGitHubRateLimited(res);
    throw new Error(`GitHub GraphQL API error: ${res.status}`);
  }
  const payload: unknown = await res.json();
  if (!isPlainObject(payload)) {
    throw new Error("Invalid GitHub GraphQL payload");
  }
  validateGraphQLErrors(payload.errors);
  if (!isPlainObject(payload.data)) {
    throw new Error("Missing data in GitHub GraphQL response");
  }
  return payload.data;
}

function parseRepoMeta(node: unknown): RepoMeta | null {
  if (!isPlainObject(node)) return null;
  const ownerNode = node.owner;
  if (
    typeof node.isPrivate !== "boolean" ||
    typeof node.isFork !== "boolean" ||
    typeof node.isArchived !== "boolean" ||
    typeof node.stargazerCount !== "number" ||
    !Number.isFinite(node.stargazerCount) ||
    !isPlainObject(ownerNode) ||
    typeof ownerNode.login !== "string" ||
    ownerNode.login.length === 0 ||
    (ownerNode.__typename !== "Organization" && ownerNode.__typename !== "User")
  ) {
    return null;
  }
  return {
    owner: ownerNode.login,
    ownerType: ownerNode.__typename === "User" ? "User" : "Organization",
    stars: node.stargazerCount,
    isPrivate: node.isPrivate,
    isFork: node.isFork,
    isArchived: node.isArchived,
  };
}

/** Star and visibility lookup for repos the merged pass did not already cover. */
async function fetchRepoMetaBatch(
  repos: Array<{ owner: string; name: string; fullName: string }>,
  token: string
): Promise<Map<string, RepoMeta>> {
  const fields = repos
    .map(
      (repo, idx) =>
        `r${idx}: repository(owner: ${JSON.stringify(repo.owner)}, name: ${JSON.stringify(
          repo.name
        )}) { isPrivate isFork isArchived stargazerCount owner { login __typename } }`
    )
    .join("\n");
  const data = await postGraphQL(`query { ${fields} }`, token);
  const result = new Map<string, RepoMeta>();
  repos.forEach((repo, idx) => {
    const meta = parseRepoMeta(data[`r${idx}`]);
    if (meta) result.set(repo.fullName.toLowerCase(), meta);
  });
  return result;
}

function collectCommitAuthors(closer: Record<string, unknown>): string[] {
  const logins: string[] = [];
  const pushUserLogin = (actor: unknown) => {
    if (!isPlainObject(actor) || !isPlainObject(actor.user)) return;
    if (typeof actor.user.login === "string") logins.push(actor.user.login);
  };
  pushUserLogin(closer.author);
  if (isPlainObject(closer.authors) && Array.isArray(closer.authors.nodes)) {
    closer.authors.nodes.forEach(pushUserLogin);
  }
  return logins;
}

function parseClosedPrEvidence(
  node: unknown,
  labels: string[]
): ClosedPrEvidence | null {
  if (!isPlainObject(node)) return null;
  const timeline = node.timelineItems;
  const events =
    isPlainObject(timeline) && Array.isArray(timeline.nodes)
      ? timeline.nodes
      : [];
  const lastClose = events.length > 0 ? events[events.length - 1] : null;

  let closedBy: string | null = null;
  let closerType: string | null = null;
  let closerCommitAuthors: string[] = [];
  if (isPlainObject(lastClose)) {
    if (
      isPlainObject(lastClose.actor) &&
      typeof lastClose.actor.login === "string"
    ) {
      closedBy = lastClose.actor.login;
    }
    if (isPlainObject(lastClose.closer)) {
      closerType =
        typeof lastClose.closer.__typename === "string"
          ? lastClose.closer.__typename
          : null;
      if (closerType === "Commit") {
        closerCommitAuthors = collectCommitAuthors(lastClose.closer);
      }
    }
  }

  return {
    state: typeof node.state === "string" ? node.state : "",
    merged: node.merged === true,
    closedAt: typeof node.closedAt === "string" ? node.closedAt : null,
    authorLogin:
      isPlainObject(node.author) && typeof node.author.login === "string"
        ? node.author.login
        : null,
    closedBy,
    closerType,
    closerCommitAuthors,
    labels,
  };
}

const CLOSED_PR_FIELDS = `state merged closedAt author { login }
  timelineItems(itemTypes: [CLOSED_EVENT], last: 1) {
    nodes {
      ... on ClosedEvent {
        actor { login }
        closer {
          __typename
          ... on Commit {
            author { user { login } }
            authors(first: 5) { nodes { user { login } } }
          }
        }
      }
    }
  }`;

async function fetchLandedPrBatch(
  batch: RepoPrChunk[],
  login: string,
  labelsByKey: Map<string, string[]>,
  metaByRepo: Map<string, RepoMeta>,
  token: string
): Promise<OpenSourcePrInput[]> {
  const fields = batch
    .map((chunk, rIdx) => {
      const prFields = chunk.numbers
        .map(
          (num, pIdx) =>
            `pr${pIdx}: pullRequest(number: ${num}) { ${CLOSED_PR_FIELDS} }`
        )
        .join(" ");
      return `r${rIdx}: repository(owner: ${JSON.stringify(
        chunk.owner
      )}, name: ${JSON.stringify(chunk.name)}) { ${prFields} }`;
    })
    .join("\n");
  const data = await postGraphQL(`query { ${fields} }`, token);

  const landed: OpenSourcePrInput[] = [];
  batch.forEach((chunk, rIdx) => {
    const repoNode = data[`r${rIdx}`];
    const meta = metaByRepo.get(chunk.fullName.toLowerCase());
    if (!isPlainObject(repoNode) || !meta) return;
    chunk.numbers.forEach((num, pIdx) => {
      const key = `${chunk.fullName.toLowerCase()}#${num}`;
      const evidence = parseClosedPrEvidence(
        repoNode[`pr${pIdx}`],
        labelsByKey.get(key) ?? []
      );
      if (!evidence || !isBotLandedPr(login, evidence)) return;
      landed.push({
        owner: meta.owner,
        ownerType: meta.ownerType,
        repo: chunk.fullName,
        stars: meta.stars,
        isPrivate: meta.isPrivate,
        isFork: meta.isFork,
        isArchived: meta.isArchived,
        mergedAt: evidence.closedAt,
        mergedBy: evidence.closedBy,
      });
    });
  });
  return landed;
}

interface BotLandedResult {
  prs: OpenSourcePrInput[];
  /**
   * False when a failure or the time budget cut the check short, so PRs it
   * would have confirmed may be missing from `prs`.
   */
  complete: boolean;
}

/**
 * Finds closed, unmerged PRs that a project landed outside GitHub's merge
 * button (see isBotLandedPr). Never throws: on any failure it logs and
 * returns what it confirmed so far, so the merged results still get saved.
 */
async function fetchBotLandedPrs(
  login: string,
  token: string,
  mergedPrs: OpenSourcePrInput[],
  deadline?: number
): Promise<BotLandedResult> {
  const landed: OpenSourcePrInput[] = [];
  let stopped = false;
  const outOfTime = () => {
    if (deadline !== undefined && Date.now() > deadline) stopped = true;
    return stopped;
  };

  try {
    if (outOfTime()) return { prs: landed, complete: false };
    const candidates = await searchPrRefs(
      `type:pr is:closed is:unmerged author:${login} -user:${login}`,
      token,
      outOfTime
    );
    if (candidates.length === 0) return { prs: landed, complete: !stopped };

    // Reuse what the merged pass already learned about each repo.
    const metaByRepo = new Map<string, RepoMeta>();
    for (const pr of mergedPrs) {
      metaByRepo.set(pr.repo.toLowerCase(), {
        owner: pr.owner,
        ownerType: pr.ownerType,
        stars: pr.stars,
        isPrivate: pr.isPrivate,
        isFork: pr.isFork,
        isArchived: pr.isArchived,
      });
    }

    const unknownRepos = new Map<
      string,
      { owner: string; name: string; fullName: string }
    >();
    for (const ref of candidates) {
      const key = ref.fullName.toLowerCase();
      if (!metaByRepo.has(key) && !unknownRepos.has(key)) {
        unknownRepos.set(key, {
          owner: ref.owner,
          name: ref.name,
          fullName: ref.fullName,
        });
      }
    }
    const unknownList = Array.from(unknownRepos.values());
    for (let i = 0; i < unknownList.length; i += MAX_REPO_META_PER_BATCH) {
      if (outOfTime()) break;
      const found = await fetchRepoMetaBatch(
        unknownList.slice(i, i + MAX_REPO_META_PER_BATCH),
        token
      );
      for (const [key, meta] of found) metaByRepo.set(key, meta);
    }

    // Only PRs in public 1,000+ star repos the member doesn't own are checked.
    const eligible = candidates.filter((ref) => {
      const meta = metaByRepo.get(ref.fullName.toLowerCase());
      return meta !== undefined && isEligibleRepo(meta, login);
    });
    const labelsByKey = new Map<string, string[]>();
    for (const ref of eligible) {
      labelsByKey.set(
        `${ref.fullName.toLowerCase()}#${ref.number}`,
        ref.labels
      );
    }

    for (const batch of buildGraphQLBatches(eligible)) {
      if (outOfTime()) break;
      landed.push(
        ...(await fetchLandedPrBatch(
          batch,
          login,
          labelsByKey,
          metaByRepo,
          token
        ))
      );
    }
    if (stopped) {
      console.warn(
        `[open-source-sync] landed-PR check for ${login} stopped at the time budget`
      );
    }
  } catch (err) {
    console.error(
      `[open-source-sync] landed-PR check failed for ${login}, keeping merged results:`,
      err
    );
    return { prs: landed, complete: false };
  }
  return { prs: landed, complete: !stopped };
}

/**
 * Rows to save when the landed-PR check didn't finish. A stored repo can owe
 * some or all of its count to landed PRs this sync couldn't confirm, so a
 * repo keeps its stored count, first date and stars when they're higher, and
 * a stored repo missing from `rows` is left as it is. The next sync whose
 * check finishes writes exact counts and removes stale repos.
 */
function keepStoredLandedCounts(
  rows: OpenSourceContributionRow[],
  stored: OpenSourceContributionRow[]
): OpenSourceContributionRow[] {
  const storedByRepo = new Map(stored.map((row) => [row.repo, row]));
  return rows.map((row) => {
    const previous = storedByRepo.get(row.repo);
    if (!previous || previous.merged_prs <= row.merged_prs) return row;
    return {
      ...row,
      stars: Math.max(row.stars, previous.stars),
      merged_prs: previous.merged_prs,
      first_merged_at:
        previous.first_merged_at < row.first_merged_at
          ? previous.first_merged_at
          : row.first_merged_at,
      last_merged_at:
        previous.last_merged_at > row.last_merged_at
          ? previous.last_merged_at
          : row.last_merged_at,
    };
  });
}

export async function syncOpenSourceContributionsForUser(
  user: { id: string; github_login: string },
  token: string,
  now: Date = new Date(),
  /** Epoch ms after which the landed-PR check starts no new requests. */
  landedDeadline?: number
): Promise<number> {
  const refs = await fetchMergedPrRefs(user.github_login, token);
  const prs = await fetchRepoAndPrMetadata(refs, token);
  const landed = await fetchBotLandedPrs(
    user.github_login,
    token,
    prs,
    landedDeadline
  );
  let rows = aggregateOpenSourceContributions(
    user.id,
    user.github_login,
    [...prs, ...landed.prs],
    now
  );

  // An unfinished landed-PR check must not shrink or delete what an earlier
  // sync confirmed: save the merged results on top of the stored rows.
  if (!landed.complete) {
    const { data: storedRows, error: storedErr } = await supabaseAdmin
      .from("open_source_contributions")
      .select(
        "user_id, owner, owner_type, repo, stars, merged_prs, first_merged_at, last_merged_at, synced_at"
      )
      .eq("user_id", user.id);
    if (storedErr) {
      throw new Error(
        `Failed to list open_source_contributions for ${user.id}: ${storedErr.message}`
      );
    }
    rows = keepStoredLandedCounts(
      rows,
      (storedRows ?? []) as OpenSourceContributionRow[]
    );
    if (rows.length > 0) {
      const { error: upsertErr } = await supabaseAdmin
        .from("open_source_contributions")
        .upsert(rows, { onConflict: "user_id,repo" });
      if (upsertErr) {
        throw new Error(
          `Failed to upsert open_source_contributions for ${user.id}: ${upsertErr.message}`
        );
      }
    }
    return rows.length;
  }

  if (rows.length === 0) {
    const { error: deleteErr } = await supabaseAdmin
      .from("open_source_contributions")
      .delete()
      .eq("user_id", user.id);
    if (deleteErr) {
      throw new Error(
        `Failed to clear open_source_contributions for ${user.id}: ${deleteErr.message}`
      );
    }
    return 0;
  }

  // Upsert before removing stale rows so a write failure cannot leave stored data empty.
  const { error: upsertErr } = await supabaseAdmin
    .from("open_source_contributions")
    .upsert(rows, { onConflict: "user_id,repo" });
  if (upsertErr) {
    throw new Error(
      `Failed to upsert open_source_contributions for ${user.id}: ${upsertErr.message}`
    );
  }

  const { data: existingRows, error: selectErr } = await supabaseAdmin
    .from("open_source_contributions")
    .select("repo")
    .eq("user_id", user.id);
  if (selectErr) {
    throw new Error(
      `Failed to list open_source_contributions for ${user.id}: ${selectErr.message}`
    );
  }

  const activeRepos = new Set(rows.map((row) => row.repo));
  const staleRepos = (existingRows ?? [])
    .map((row) => row.repo)
    .filter((repo) => !activeRepos.has(repo));

  for (let i = 0; i < staleRepos.length; i += STALE_DELETE_CHUNK_SIZE) {
    const chunk = staleRepos.slice(i, i + STALE_DELETE_CHUNK_SIZE);
    const { error: deleteErr } = await supabaseAdmin
      .from("open_source_contributions")
      .delete()
      .eq("user_id", user.id)
      .in("repo", chunk);
    if (deleteErr) {
      throw new Error(
        `Failed to delete stale open_source_contributions for ${user.id}: ${deleteErr.message}`
      );
    }
  }

  return rows.length;
}

const DEFAULT_SYNC_BATCH_SIZE = 25;

/**
 * Longest rate-limit wait handed back to the caller. GitHub's Search API
 * refills within a minute, so sleeping out a short reset and calling again is
 * cheaper than ending the day's run; a longer reset still ends it.
 */
export const MAX_RATE_LIMIT_WAIT_SECONDS = 120;

/** Seconds until the limit resets, preferring the server's own wait hint. */
function rateLimitWaitSeconds(
  err: GitHubRateLimitError,
  at: Date
): number | null {
  if (
    typeof err.retryAfter === "number" &&
    Number.isFinite(err.retryAfter) &&
    err.retryAfter >= 0
  ) {
    return Math.ceil(err.retryAfter);
  }
  const resetAt = err.resetAt;
  if (resetAt && Number.isFinite(resetAt.getTime())) {
    return Math.max(0, Math.ceil((resetAt.getTime() - at.getTime()) / 1000));
  }
  return null;
}

export async function syncAllMembersOpenSourceContributions(
  now: Date = new Date(),
  batchSize: number = DEFAULT_SYNC_BATCH_SIZE,
  cursor: string | null = null,
  /** Epoch ms after which no new user is started (host function limits). */
  deadline?: number
): Promise<{
  syncedUsers: number;
  failedUsers: number;
  nextCursor: string | null;
  /** True when the deadline cut the batch short; call again to continue. */
  hasMore?: boolean;
  /** True when GitHub refused more requests; the cursor is kept for later. */
  rateLimited?: boolean;
  /**
   * Seconds until the rate limit resets, present only when the reset is close
   * enough that waiting beats ending the run.
   */
  retryAfterSeconds?: number;
  /** True when no server GitHub token could be resolved; the cursor is kept. */
  noToken?: boolean;
}> {
  const usersTable = supabaseAdmin.from("users");
  if (typeof usersTable?.select !== "function") {
    return { syncedUsers: 0, failedUsers: 0, nextCursor: null };
  }

  let query = usersTable
    .select("id, github_login")
    .eq("is_public", true)
    .order("id", { ascending: true })
    .limit(batchSize);
  if (cursor) {
    query = query.gt("id", cursor);
  }

  const { data: users, error } = await query;
  if (error || !users) {
    console.error("[open-source-sync] failed to list users:", error?.message);
    throw new Error(
      error?.message || "Failed to list users for open-source sync"
    );
  }

  let syncedUsers = 0;
  let failedUsers = 0;
  let lastId: string | null = null;
  let hitRateLimit = false;
  let rateLimitRetryAfterSeconds: number | null = null;
  let outOfTime = false;
  let missingToken = false;

  for (const user of users) {
    if (deadline !== undefined && Date.now() > deadline) {
      outOfTime = true;
      break;
    }
    if (!user.github_login) {
      lastId = user.id;
      continue;
    }
    try {
      const token = await resolveServerGitHubToken();
      if (!token) {
        // Without a token nobody can be synced. Leave the cursor before this
        // member, so the batch is not counted as done and tried again later.
        console.warn("[open-source-sync] no server GitHub token, stopping");
        missingToken = true;
        break;
      }
      await syncOpenSourceContributionsForUser(
        { id: user.id, github_login: user.github_login },
        token,
        now,
        deadline === undefined ? undefined : deadline + LANDED_PASS_GRACE_MS
      );
      syncedUsers += 1;
      lastId = user.id;
    } catch (err) {
      if (err instanceof GitHubRateLimitError) {
        console.warn(
          "[open-source-sync] rate limited, stopping batch early:",
          err.message
        );
        hitRateLimit = true;
        const wait = rateLimitWaitSeconds(err, now);
        // A reset already in the past is no hint worth acting on: retrying at
        // once is the back-to-back empty call this job used to make.
        if (wait !== null && wait > 0 && wait <= MAX_RATE_LIMIT_WAIT_SECONDS) {
          rateLimitRetryAfterSeconds = wait;
        }
        break;
      }
      failedUsers += 1;
      lastId = user.id;
      console.error(
        `[open-source-sync] failed for user ${user.github_login}:`,
        err
      );
    }
  }

  const reachedEnd =
    !hitRateLimit && !outOfTime && !missingToken && users.length < batchSize;
  const nextCursor = reachedEnd ? null : (lastId ?? cursor);

  return {
    syncedUsers,
    failedUsers,
    nextCursor,
    ...(outOfTime ? { hasMore: true } : {}),
    ...(hitRateLimit ? { rateLimited: true } : {}),
    ...(rateLimitRetryAfterSeconds !== null
      ? { retryAfterSeconds: rateLimitRetryAfterSeconds }
      : {}),
    ...(missingToken ? { noToken: true } : {}),
  };
}

export async function getOpenSourceContributionsForUser(
  login: string
): Promise<{
  isMember: boolean;
  hidden: boolean;
  owners: OpenSourceOwnerSummary[];
}> {
  const user = await getUserByUsername(login);
  if (!user) {
    return { isMember: false, hidden: false, owners: [] };
  }

  // Which widgets the member shows on their public profile. Throw rather than
  // falling back to "shown": the API and badge are cached, so a failed read
  // would keep serving contributions the member hid.
  const { data: widgetsRow, error: widgetsError } = await supabaseAdmin
    .from("users")
    .select("public_widgets")
    .eq("id", user.id)
    .single();
  if (widgetsError) throw new Error("Public widgets unavailable");

  const widgets = widgetsRow?.public_widgets;
  if (Array.isArray(widgets) && !widgets.includes("opensource")) {
    return { isMember: true, hidden: true, owners: [] };
  }

  const { data, error } = await supabaseAdmin
    .from("open_source_contributions")
    .select(
      "owner, owner_type, repo, stars, merged_prs, first_merged_at, last_merged_at"
    )
    .eq("user_id", user.id)
    .order("stars", { ascending: false });

  // A failed read is not "no contributions": throw so callers don't cache an
  // empty result for a member who has merged PRs.
  if (error) throw error;

  return {
    isMember: true,
    hidden: false,
    owners: groupContributionsByOwner(data ?? []),
  };
}
