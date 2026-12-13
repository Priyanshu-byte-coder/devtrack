"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type SyncStatusType =
  "idle" | "syncing" | "completed" | "rate_limited" | "error";

export interface SyncStatusData {
  status: SyncStatusType;
  inProgress: boolean;
  lastSyncedAt: string | null;
  nextRetryAt: string | null;
  rateLimitRemaining: number | null;
  rateLimitResetAt: string | null;
  lastError: string | null;
  lastErrorCode: string | null;
  totalItemsSynced: number;
  checkpointsCount: number;
}

export interface TriggerSyncResult {
  ok: boolean;
  alreadySyncing?: boolean;
  rateLimited?: boolean;
  notModified?: boolean;
  commitsInserted?: number;
  partialErrorsCount?: number;
  firstPartialError?: string;
  errorMessage?: string;
}

interface CacheEntry {
  data: SyncStatusData | null;
  error: string | null;
  fetchedAt: number;
}

const CACHE_TTL_MS = 15_000;
const POLL_INTERVAL_MS = 3_000;

const cacheByAccount = new Map<string, CacheEntry>();
const inFlightGets = new Map<string, Promise<SyncStatusData | null>>();
const listenersByAccount = new Map<string, Set<() => void>>();

function accountKey(accountId: string | null | undefined): string {
  return accountId ?? "__default__";
}

function notifyListeners(key: string): void {
  const listeners = listenersByAccount.get(key);
  if (!listeners) return;
  for (const listener of listeners) {
    listener();
  }
}

function buildSyncUrl(accountId: string | null | undefined): string {
  if (!accountId) return "/api/sync";
  const params = new URLSearchParams({ accountId });
  return `/api/sync?${params.toString()}`;
}

function isSyncStatusData(value: unknown): value is SyncStatusData {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<SyncStatusData>;
  return (
    typeof v.status === "string" &&
    typeof v.inProgress === "boolean" &&
    typeof v.totalItemsSynced === "number"
  );
}

async function fetchSyncStatusShared(
  accountId: string | null | undefined,
  force = false
): Promise<SyncStatusData | null> {
  const key = accountKey(accountId);
  const cached = cacheByAccount.get(key);
  if (!force && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  const existing = inFlightGets.get(key);
  if (existing) return existing;

  let work: Promise<SyncStatusData | null> | undefined;
  work = (async () => {
    try {
      const res = await fetch(buildSyncUrl(accountId), { cache: "no-store" });
      if (!res.ok) {
        const message =
          res.status === 401
            ? "Authentication required"
            : `Unable to load sync status (${res.status})`;
        cacheByAccount.set(key, {
          data: cached?.data ?? null,
          error: message,
          fetchedAt: Date.now(),
        });
        notifyListeners(key);
        return cached?.data ?? null;
      }

      const json: unknown = await res.json();
      if (!isSyncStatusData(json)) {
        cacheByAccount.set(key, {
          data: cached?.data ?? null,
          error: "Invalid sync status response",
          fetchedAt: Date.now(),
        });
        notifyListeners(key);
        return cached?.data ?? null;
      }

      cacheByAccount.set(key, {
        data: json,
        error: null,
        fetchedAt: Date.now(),
      });
      notifyListeners(key);
      return json;
    } catch {
      cacheByAccount.set(key, {
        data: cached?.data ?? null,
        error: "Unable to reach sync service",
        fetchedAt: Date.now(),
      });
      notifyListeners(key);
      return cached?.data ?? null;
    } finally {
      if (inFlightGets.get(key) === work) {
        inFlightGets.delete(key);
      }
    }
  })();

  inFlightGets.set(key, work);
  return work;
}

/** Test isolation helper. */
export function resetSyncStatusCache(): void {
  cacheByAccount.clear();
  inFlightGets.clear();
  listenersByAccount.clear();
}

export function useSyncStatus(
  accountId?: string | null,
  options: { enabled?: boolean } = {}
) {
  const { enabled = true } = options;
  const key = accountKey(accountId);
  const initial = cacheByAccount.get(key);
  const [statusState, setStatusState] = useState<{
    key: string;
    data: SyncStatusData | null;
    error: string | null;
    loading: boolean;
  }>(() => ({
    key,
    data: initial?.data ?? null,
    error: initial?.error ?? null,
    loading: enabled && !initial,
  }));
  const [triggerState, setTriggerState] = useState<{
    key: string;
    active: boolean;
  }>({ key, active: false });
  const activeKeyRef = useRef(key);
  activeKeyRef.current = key;

  const currentCacheEntry = cacheByAccount.get(key);
  const currentFreshEntry =
    currentCacheEntry && Date.now() - currentCacheEntry.fetchedAt < CACHE_TTL_MS
      ? currentCacheEntry
      : null;

  // Derive synchronously for the active account key so switching accounts never
  // renders Account A's data/loading/triggering or schedules Account B polling.
  const data =
    statusState.key === key
      ? statusState.data
      : (currentFreshEntry?.data ?? null);
  const error =
    statusState.key === key
      ? statusState.error
      : (currentFreshEntry?.error ?? null);
  const loading = !enabled
    ? false
    : statusState.key === key
      ? statusState.loading
      : !currentFreshEntry;
  const triggering = triggerState.key === key && triggerState.active;

  useEffect(() => {
    setTriggerState((prev) =>
      prev.key === key && !prev.active ? prev : { key, active: false }
    );

    if (!enabled) {
      setStatusState({ key, data: null, error: null, loading: false });
      return;
    }

    let cancelled = false;
    const syncFromCache = () => {
      if (cancelled || activeKeyRef.current !== key) return;
      const entry = cacheByAccount.get(key);
      if (entry) {
        setStatusState({
          key,
          data: entry.data,
          error: entry.error,
          loading: false,
        });
      }
    };

    let listeners = listenersByAccount.get(key);
    if (!listeners) {
      listeners = new Set();
      listenersByAccount.set(key, listeners);
    }
    listeners.add(syncFromCache);

    const existing = cacheByAccount.get(key);
    if (existing && Date.now() - existing.fetchedAt < CACHE_TTL_MS) {
      setStatusState({
        key,
        data: existing.data,
        error: existing.error,
        loading: false,
      });
    } else {
      // Clear previous account data immediately so stale Account A state cannot
      // linger or drive polling while uncached/expired Account B is loading.
      setStatusState({ key, data: null, error: null, loading: true });
      void fetchSyncStatusShared(accountId, false);
    }

    return () => {
      cancelled = true;
      listeners?.delete(syncFromCache);
      if (listeners && listeners.size === 0) {
        listenersByAccount.delete(key);
      }
    };
  }, [accountId, enabled, key]);

  useEffect(() => {
    if (!enabled || loading || !data?.inProgress) return;
    const timer = setInterval(() => {
      void fetchSyncStatusShared(accountId, true);
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [accountId, data?.inProgress, enabled, loading]);

  const refreshStatus = useCallback(async () => {
    await fetchSyncStatusShared(accountId, true);
  }, [accountId]);

  const triggerSync = useCallback(async (): Promise<TriggerSyncResult> => {
    const triggerKey = key;
    const triggerAccountId = accountId;
    setTriggerState({ key: triggerKey, active: true });
    const current = cacheByAccount.get(triggerKey)?.data ?? null;
    if (current) {
      cacheByAccount.set(triggerKey, {
        data: { ...current, status: "syncing", inProgress: true },
        error: null,
        fetchedAt: Date.now(),
      });
      notifyListeners(triggerKey);
    }

    try {
      const res = await fetch(buildSyncUrl(triggerAccountId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const json = (await res.json().catch(() => null)) as {
        summary?: SyncStatusData;
        alreadySyncing?: boolean;
        notModified?: boolean;
        commitsInserted?: number;
        reposSynced?: number;
        errorsCount?: number;
        errors?: Array<{ repo: string; code: string; message: string }>;
        error?: string;
        message?: string;
        rateLimit?: { resetAt?: string | null };
      } | null;

      if (json?.summary && isSyncStatusData(json.summary)) {
        cacheByAccount.set(triggerKey, {
          data: json.summary,
          error: null,
          fetchedAt: Date.now(),
        });
        notifyListeners(triggerKey);
      }

      if (res.status === 409 || json?.alreadySyncing) {
        return { ok: true, alreadySyncing: true };
      }

      if (res.status === 429 || json?.error === "GITHUB_RATE_LIMITED") {
        if (!json?.summary) {
          cacheByAccount.set(triggerKey, {
            data: {
              ...(current ?? {
                totalItemsSynced: 0,
                checkpointsCount: 0,
                lastSyncedAt: null,
                rateLimitRemaining: 0,
                lastErrorCode: "GITHUB_RATE_LIMITED",
              }),
              status: "rate_limited",
              inProgress: false,
              nextRetryAt: json?.rateLimit?.resetAt ?? null,
              rateLimitResetAt: json?.rateLimit?.resetAt ?? null,
              lastError: json?.message ?? "GitHub rate limit reached",
              lastErrorCode: "GITHUB_RATE_LIMITED",
            },
            error: null,
            fetchedAt: Date.now(),
          });
          notifyListeners(triggerKey);
        }
        return {
          ok: false,
          rateLimited: true,
          errorMessage: json?.message ?? "GitHub rate limit reached",
        };
      }

      if (!res.ok) {
        const msg =
          json?.message ??
          (res.status === 401
            ? "GitHub authentication expired"
            : `Sync failed (${res.status})`);
        if (!json?.summary) {
          cacheByAccount.set(triggerKey, {
            data: current
              ? {
                  ...current,
                  status: "error",
                  inProgress: false,
                  lastError: msg,
                }
              : null,
            error: current ? null : msg,
            fetchedAt: Date.now(),
          });
          notifyListeners(triggerKey);
        }
        return { ok: false, errorMessage: msg };
      }

      if (!json?.summary) {
        await fetchSyncStatusShared(triggerAccountId, true);
      }

      if (
        (json?.commitsInserted ?? 0) > 0 ||
        !json?.errorsCount ||
        (json?.reposSynced ?? 0) > 0
      ) {
        window.dispatchEvent(new Event("devtrack:sync"));
      }

      if (json?.summary?.status === "rate_limited") {
        return {
          ok: false,
          rateLimited: true,
          commitsInserted: json?.commitsInserted ?? 0,
          errorMessage: json.summary.lastError ?? "GitHub rate limit reached",
        };
      }

      const activeErrorsCount = json?.errorsCount ?? 0;
      const activeErrorMessage =
        json?.errors?.[0]?.message ??
        json?.summary?.lastError ??
        "Some repositories failed to sync";

      if (json?.summary?.status === "error") {
        return {
          ok: false,
          commitsInserted: json?.commitsInserted ?? 0,
          errorMessage: activeErrorMessage,
        };
      }

      if (
        activeErrorsCount > 0 &&
        (json?.reposSynced ?? 0) === 0 &&
        (json?.commitsInserted ?? 0) === 0
      ) {
        return {
          ok: false,
          commitsInserted: json?.commitsInserted ?? 0,
          errorMessage: activeErrorMessage,
        };
      }

      return {
        ok: true,
        notModified: json?.notModified,
        commitsInserted: json?.commitsInserted ?? 0,
        partialErrorsCount: activeErrorsCount,
        firstPartialError:
          activeErrorsCount > 0 ? activeErrorMessage : undefined,
      };
    } catch {
      const msg = "Failed to sync GitHub data";
      cacheByAccount.set(triggerKey, {
        data: current
          ? { ...current, status: "error", inProgress: false, lastError: msg }
          : null,
        error: current ? null : msg,
        fetchedAt: Date.now(),
      });
      notifyListeners(triggerKey);
      return { ok: false, errorMessage: msg };
    } finally {
      if (activeKeyRef.current === triggerKey) {
        setTriggerState({ key: triggerKey, active: false });
      }
    }
  }, [accountId, key]);

  return {
    data,
    loading,
    error,
    triggering,
    inProgress: Boolean(triggering || data?.inProgress),
    refreshStatus,
    triggerSync,
  };
}
