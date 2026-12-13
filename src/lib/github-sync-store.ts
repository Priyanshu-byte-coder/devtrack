import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Json } from "@/types/supabase";

export type SyncResourceType =
  "commits" | "pull_requests" | "events" | "repositories";

export type SyncStatus =
  "idle" | "syncing" | "completed" | "rate_limited" | "error";

export interface SyncScope {
  userId: string;
  githubAccountId: string;
  repoFullName: string;
  resourceType: SyncResourceType;
}

export interface SyncCheckpointRecord {
  id: string;
  userId: string;
  githubAccountId: string;
  repoFullName: string;
  resourceType: SyncResourceType;
  cursor: string | null;
  sinceTimestamp: string | null;
  etag: string | null;
  lastModified: string | null;
  status: SyncStatus;
  itemsSynced: number;
  retryCount: number;
  nextRetryAt: string | null;
  lastError: string | null;
  lastErrorCode: string | null;
  rateLimitRemaining: number | null;
  rateLimitResetAt: string | null;
  leaseToken: string | null;
  leaseUntil: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SyncedCommitInput {
  sha: string;
  authoredAt: string;
  messageHeadline: string;
  htmlUrl: string;
  repoUrl: string;
  repoDescription?: string | null;
}

export interface SyncedCommitRecord {
  id: string;
  userId: string;
  githubAccountId: string;
  repoFullName: string;
  commitSha: string;
  authoredAt: string;
  messageHeadline: string;
  htmlUrl: string;
  repoUrl: string;
  repoDescription: string | null;
}

export interface CommitPageParams {
  scope: SyncScope;
  leaseToken: string;
  commits: SyncedCommitInput[];
  cursor: string | null;
  sinceTimestamp?: string | null;
  rateLimitRemaining?: number | null;
  rateLimitResetAt?: string | null;
}

export interface ReleaseLeaseParams {
  scope: SyncScope;
  leaseToken: string;
  status: SyncStatus;
  cursor?: string | null;
  clearCursor?: boolean;
  sinceTimestamp?: string | null;
  etag?: string | null;
  lastModified?: string | null;
  retryCount?: number;
  nextRetryAt?: string | null;
  lastError?: string | null;
  lastErrorCode?: string | null;
  rateLimitRemaining?: number | null;
  rateLimitResetAt?: string | null;
  lastSyncedAt?: string | null;
}

export interface SyncCheckpointStore {
  getCheckpoint(scope: SyncScope): Promise<SyncCheckpointRecord | null>;
  listUserCheckpoints(
    userId: string,
    githubAccountId?: string
  ): Promise<SyncCheckpointRecord[]>;
  acquireLease(
    scope: SyncScope,
    leaseToken: string,
    leaseSeconds?: number
  ): Promise<{ acquired: boolean; checkpoint: SyncCheckpointRecord }>;
  commitPage(params: CommitPageParams): Promise<{
    committed: boolean;
    inserted: number;
    checkpoint?: SyncCheckpointRecord;
  }>;
  releaseLease(
    params: ReleaseLeaseParams
  ): Promise<{ released: boolean; checkpoint?: SyncCheckpointRecord }>;
  listSyncedCommits(
    userId: string,
    options?: {
      githubAccountId?: string;
      repoFullName?: string;
      since?: string;
      limit?: number;
    }
  ): Promise<SyncedCommitRecord[]>;
}

interface RawCheckpointRow {
  id: string;
  user_id: string;
  github_account_id: string;
  repo_full_name: string;
  resource_type: string;
  cursor: string | null;
  since_timestamp: string | null;
  etag: string | null;
  last_modified: string | null;
  status: string;
  items_synced: number;
  retry_count: number;
  next_retry_at: string | null;
  last_error: string | null;
  last_error_code: string | null;
  rate_limit_remaining: number | null;
  rate_limit_reset_at: string | null;
  lease_token: string | null;
  lease_until: string | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

function mapCheckpointRow(row: RawCheckpointRow): SyncCheckpointRecord {
  return {
    id: row.id,
    userId: row.user_id,
    githubAccountId: row.github_account_id,
    repoFullName: row.repo_full_name,
    resourceType: row.resource_type as SyncResourceType,
    cursor: row.cursor,
    sinceTimestamp: row.since_timestamp,
    etag: row.etag,
    lastModified: row.last_modified,
    status: row.status as SyncStatus,
    itemsSynced: row.items_synced,
    retryCount: row.retry_count,
    nextRetryAt: row.next_retry_at,
    lastError: row.last_error,
    lastErrorCode: row.last_error_code,
    rateLimitRemaining: row.rate_limit_remaining,
    rateLimitResetAt: row.rate_limit_reset_at,
    leaseToken: row.lease_token,
    leaseUntil: row.lease_until,
    lastSyncedAt: row.last_synced_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * PostgreSQL/Supabase-backed checkpoint store using atomic PL/pgSQL RPCs for
 * concurrency-safe lease acquisition, transactional page commits, and user isolation.
 */
export class SupabaseSyncCheckpointStore implements SyncCheckpointStore {
  async getCheckpoint(scope: SyncScope): Promise<SyncCheckpointRecord | null> {
    const { data, error } = await supabaseAdmin
      .from("github_sync_checkpoints")
      .select(
        "id,user_id,github_account_id,repo_full_name,resource_type,cursor,since_timestamp,etag,last_modified,status,items_synced,retry_count,next_retry_at,last_error,last_error_code,rate_limit_remaining,rate_limit_reset_at,lease_token,lease_until,last_synced_at,created_at,updated_at"
      )
      .eq("user_id", scope.userId)
      .eq("github_account_id", scope.githubAccountId)
      .eq("repo_full_name", scope.repoFullName)
      .eq("resource_type", scope.resourceType)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to load sync checkpoint: ${error.message}`);
    }

    return data ? mapCheckpointRow(data as RawCheckpointRow) : null;
  }

  async listUserCheckpoints(
    userId: string,
    githubAccountId?: string
  ): Promise<SyncCheckpointRecord[]> {
    let query = supabaseAdmin
      .from("github_sync_checkpoints")
      .select(
        "id,user_id,github_account_id,repo_full_name,resource_type,cursor,since_timestamp,etag,last_modified,status,items_synced,retry_count,next_retry_at,last_error,last_error_code,rate_limit_remaining,rate_limit_reset_at,lease_token,lease_until,last_synced_at,created_at,updated_at"
      )
      .eq("user_id", userId)
      .order("updated_at", { ascending: false });

    if (githubAccountId) {
      query = query.eq("github_account_id", githubAccountId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed to list sync checkpoints: ${error.message}`);
    }

    return (data ?? []).map((row) => mapCheckpointRow(row as RawCheckpointRow));
  }

  async acquireLease(
    scope: SyncScope,
    leaseToken: string,
    leaseSeconds: number = 120
  ): Promise<{ acquired: boolean; checkpoint: SyncCheckpointRecord }> {
    const { data, error } = await supabaseAdmin.rpc(
      "acquire_github_sync_lease",
      {
        p_user_id: scope.userId,
        p_github_account_id: scope.githubAccountId,
        p_repo_full_name: scope.repoFullName,
        p_resource_type: scope.resourceType,
        p_lease_token: leaseToken,
        p_lease_seconds: leaseSeconds,
      }
    );

    if (error || !data || typeof data !== "object") {
      throw new Error(
        `Failed to acquire sync lease: ${error?.message ?? "empty response"}`
      );
    }

    const payload = data as unknown as {
      acquired: boolean;
      checkpoint: RawCheckpointRow;
    };

    return {
      acquired: Boolean(payload.acquired),
      checkpoint: mapCheckpointRow(payload.checkpoint),
    };
  }

  async commitPage(params: CommitPageParams): Promise<{
    committed: boolean;
    inserted: number;
    checkpoint?: SyncCheckpointRecord;
  }> {
    const commitsPayload = params.commits.map((c) => ({
      sha: c.sha,
      authored_at: c.authoredAt,
      message_headline: c.messageHeadline,
      html_url: c.htmlUrl,
      repo_url: c.repoUrl,
      repo_description: c.repoDescription ?? null,
    })) as unknown as Json;

    const { data, error } = await supabaseAdmin.rpc("commit_github_sync_page", {
      p_user_id: params.scope.userId,
      p_github_account_id: params.scope.githubAccountId,
      p_repo_full_name: params.scope.repoFullName,
      p_resource_type: params.scope.resourceType,
      p_lease_token: params.leaseToken,
      p_commits: commitsPayload,
      p_cursor: params.cursor,
      p_since_timestamp: params.sinceTimestamp ?? null,
      p_rate_limit_remaining: params.rateLimitRemaining ?? null,
      p_rate_limit_reset_at: params.rateLimitResetAt ?? null,
    });

    if (error || !data || typeof data !== "object") {
      throw new Error(
        `Failed to commit sync page: ${error?.message ?? "empty response"}`
      );
    }

    const payload = data as unknown as {
      committed: boolean;
      inserted?: number;
      checkpoint?: RawCheckpointRow;
    };

    return {
      committed: Boolean(payload.committed),
      inserted: payload.inserted ?? 0,
      checkpoint: payload.checkpoint
        ? mapCheckpointRow(payload.checkpoint)
        : undefined,
    };
  }

  async releaseLease(
    params: ReleaseLeaseParams
  ): Promise<{ released: boolean; checkpoint?: SyncCheckpointRecord }> {
    const { data, error } = await supabaseAdmin.rpc(
      "release_github_sync_lease",
      {
        p_user_id: params.scope.userId,
        p_github_account_id: params.scope.githubAccountId,
        p_repo_full_name: params.scope.repoFullName,
        p_resource_type: params.scope.resourceType,
        p_lease_token: params.leaseToken,
        p_status: params.status,
        p_cursor: params.cursor ?? null,
        p_clear_cursor: params.clearCursor ?? false,
        p_since_timestamp: params.sinceTimestamp ?? null,
        p_etag: params.etag ?? null,
        p_last_modified: params.lastModified ?? null,
        p_retry_count: params.retryCount ?? 0,
        p_next_retry_at: params.nextRetryAt ?? null,
        p_last_error: params.lastError ?? null,
        p_last_error_code: params.lastErrorCode ?? null,
        p_rate_limit_remaining: params.rateLimitRemaining ?? null,
        p_rate_limit_reset_at: params.rateLimitResetAt ?? null,
        p_last_synced_at: params.lastSyncedAt ?? null,
      }
    );

    if (error || !data || typeof data !== "object") {
      throw new Error(
        `Failed to release sync lease: ${error?.message ?? "empty response"}`
      );
    }

    const payload = data as unknown as {
      released: boolean;
      checkpoint?: RawCheckpointRow;
    };

    return {
      released: Boolean(payload.released),
      checkpoint: payload.checkpoint
        ? mapCheckpointRow(payload.checkpoint)
        : undefined,
    };
  }

  async listSyncedCommits(
    userId: string,
    options: {
      githubAccountId?: string;
      repoFullName?: string;
      since?: string;
      limit?: number;
    } = {}
  ): Promise<SyncedCommitRecord[]> {
    let query = supabaseAdmin
      .from("github_synced_commits")
      .select(
        "id,user_id,github_account_id,repo_full_name,commit_sha,authored_at,message_headline,html_url,repo_url,repo_description"
      )
      .eq("user_id", userId)
      .order("authored_at", { ascending: false })
      .limit(options.limit ?? 1000);

    if (options.githubAccountId) {
      query = query.eq("github_account_id", options.githubAccountId);
    }
    if (options.repoFullName) {
      query = query.eq("repo_full_name", options.repoFullName);
    }
    if (options.since) {
      query = query.gte("authored_at", options.since);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed to query synced commits: ${error.message}`);
    }

    return (data ?? []).map((row) => ({
      id: row.id,
      userId: row.user_id,
      githubAccountId: row.github_account_id,
      repoFullName: row.repo_full_name,
      commitSha: row.commit_sha,
      authoredAt: row.authored_at,
      messageHeadline: row.message_headline,
      htmlUrl: row.html_url,
      repoUrl: row.repo_url,
      repoDescription: row.repo_description,
    }));
  }
}

function scopeKey(scope: SyncScope): string {
  return `${scope.userId}::${scope.githubAccountId}::${scope.repoFullName}::${scope.resourceType}`;
}

/**
 * In-memory checkpoint and commit store implementing the exact same leasing,
 * idempotent commit deduplication, and user-scoping semantics for unit tests.
 */
export class InMemorySyncCheckpointStore implements SyncCheckpointStore {
  private readonly checkpoints = new Map<string, SyncCheckpointRecord>();
  private readonly commits = new Map<string, SyncedCommitRecord>();
  private readonly nowFn: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
  }

  async getCheckpoint(scope: SyncScope): Promise<SyncCheckpointRecord | null> {
    const found = this.checkpoints.get(scopeKey(scope));
    return found ? { ...found } : null;
  }

  async listUserCheckpoints(
    userId: string,
    githubAccountId?: string
  ): Promise<SyncCheckpointRecord[]> {
    return Array.from(this.checkpoints.values())
      .filter(
        (cp) =>
          cp.userId === userId &&
          (!githubAccountId || cp.githubAccountId === githubAccountId)
      )
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map((cp) => ({ ...cp }));
  }

  async acquireLease(
    scope: SyncScope,
    leaseToken: string,
    leaseSeconds: number = 120
  ): Promise<{ acquired: boolean; checkpoint: SyncCheckpointRecord }> {
    const key = scopeKey(scope);
    const nowMs = this.nowFn();
    const nowIso = new Date(nowMs).toISOString();
    let existing = this.checkpoints.get(key);

    if (!existing) {
      existing = {
        id: `cp_${this.checkpoints.size + 1}`,
        userId: scope.userId,
        githubAccountId: scope.githubAccountId,
        repoFullName: scope.repoFullName,
        resourceType: scope.resourceType,
        cursor: null,
        sinceTimestamp: null,
        etag: null,
        lastModified: null,
        status: "idle",
        itemsSynced: 0,
        retryCount: 0,
        nextRetryAt: null,
        lastError: null,
        lastErrorCode: null,
        rateLimitRemaining: null,
        rateLimitResetAt: null,
        leaseToken: null,
        leaseUntil: null,
        lastSyncedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      this.checkpoints.set(key, existing);
    }

    if (
      existing.status === "syncing" &&
      existing.leaseUntil !== null &&
      Date.parse(existing.leaseUntil) > nowMs
    ) {
      return { acquired: false, checkpoint: { ...existing } };
    }

    const updated: SyncCheckpointRecord = {
      ...existing,
      status: "syncing",
      leaseToken,
      leaseUntil: new Date(
        nowMs + Math.max(1, leaseSeconds) * 1000
      ).toISOString(),
      updatedAt: nowIso,
    };
    this.checkpoints.set(key, updated);
    return { acquired: true, checkpoint: { ...updated } };
  }

  async commitPage(params: CommitPageParams): Promise<{
    committed: boolean;
    inserted: number;
    checkpoint?: SyncCheckpointRecord;
  }> {
    const key = scopeKey(params.scope);
    const existing = this.checkpoints.get(key);
    if (!existing || existing.leaseToken !== params.leaseToken) {
      return { committed: false, inserted: 0 };
    }

    let inserted = 0;
    for (const commit of params.commits) {
      const commitKey = `${params.scope.userId}::${params.scope.githubAccountId}::${params.scope.repoFullName}::${commit.sha}`;
      if (!this.commits.has(commitKey)) {
        this.commits.set(commitKey, {
          id: `commit_${this.commits.size + 1}`,
          userId: params.scope.userId,
          githubAccountId: params.scope.githubAccountId,
          repoFullName: params.scope.repoFullName,
          commitSha: commit.sha,
          authoredAt: commit.authoredAt,
          messageHeadline: commit.messageHeadline,
          htmlUrl: commit.htmlUrl,
          repoUrl: commit.repoUrl,
          repoDescription: commit.repoDescription ?? null,
        });
        inserted++;
      }
    }

    const updated: SyncCheckpointRecord = {
      ...existing,
      cursor: params.cursor,
      sinceTimestamp: params.sinceTimestamp ?? existing.sinceTimestamp,
      itemsSynced: existing.itemsSynced + inserted,
      rateLimitRemaining:
        params.rateLimitRemaining ?? existing.rateLimitRemaining,
      rateLimitResetAt: params.rateLimitResetAt ?? existing.rateLimitResetAt,
      updatedAt: new Date(this.nowFn()).toISOString(),
    };
    this.checkpoints.set(key, updated);
    return { committed: true, inserted, checkpoint: { ...updated } };
  }

  async releaseLease(
    params: ReleaseLeaseParams
  ): Promise<{ released: boolean; checkpoint?: SyncCheckpointRecord }> {
    const key = scopeKey(params.scope);
    const existing = this.checkpoints.get(key);
    if (!existing || existing.leaseToken !== params.leaseToken) {
      return { released: false };
    }

    const updated: SyncCheckpointRecord = {
      ...existing,
      status: params.status,
      cursor: params.clearCursor
        ? null
        : params.cursor !== undefined
          ? params.cursor
          : existing.cursor,
      sinceTimestamp: params.sinceTimestamp ?? existing.sinceTimestamp,
      etag: params.etag ?? existing.etag,
      lastModified: params.lastModified ?? existing.lastModified,
      retryCount: Math.max(0, params.retryCount ?? 0),
      nextRetryAt: params.nextRetryAt !== undefined ? params.nextRetryAt : null,
      lastError: params.lastError !== undefined ? params.lastError : null,
      lastErrorCode:
        params.lastErrorCode !== undefined ? params.lastErrorCode : null,
      rateLimitRemaining:
        params.rateLimitRemaining ?? existing.rateLimitRemaining,
      rateLimitResetAt: params.rateLimitResetAt ?? existing.rateLimitResetAt,
      lastSyncedAt: params.lastSyncedAt ?? existing.lastSyncedAt,
      leaseToken: null,
      leaseUntil: null,
      updatedAt: new Date(this.nowFn()).toISOString(),
    };
    this.checkpoints.set(key, updated);
    return { released: true, checkpoint: { ...updated } };
  }

  async listSyncedCommits(
    userId: string,
    options: {
      githubAccountId?: string;
      repoFullName?: string;
      since?: string;
      limit?: number;
    } = {}
  ): Promise<SyncedCommitRecord[]> {
    const sinceMs = options.since ? Date.parse(options.since) : -Infinity;
    return Array.from(this.commits.values())
      .filter(
        (c) =>
          c.userId === userId &&
          (!options.githubAccountId ||
            c.githubAccountId === options.githubAccountId) &&
          (!options.repoFullName || c.repoFullName === options.repoFullName) &&
          Date.parse(c.authoredAt) >= sinceMs
      )
      .sort((a, b) => Date.parse(b.authoredAt) - Date.parse(a.authoredAt))
      .slice(0, options.limit ?? 1000)
      .map((c) => ({ ...c }));
  }
}

export const defaultSyncCheckpointStore = new SupabaseSyncCheckpointStore();
