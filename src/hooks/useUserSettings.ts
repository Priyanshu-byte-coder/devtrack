"use client";

import { useCallback, useEffect, useState } from "react";

export type UserSettings = {
  id: string;
  github_login: string;
  bio: string;
  is_public: boolean;
  leaderboard_opt_in: boolean;
  weekly_digest_opt_in: boolean;
  pinned_repos: string[];
  has_wakatime_key: boolean;
  discord_webhook_url: string | null;
  timezone: string;
  webhook_url: string | null;
  discord_muted_until: string | null;
  preferred_locale: string;
  public_since?: string | null;
  show_weekly_goals?: boolean;
  public_widgets?: string[];
  seen_onboarding?: boolean;
};

export type UseUserSettingsResult<TData extends UserSettings = UserSettings> = {
  data: TData | null;
  loading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
};

export type UseUserSettingsOptions = {
  enabled?: boolean;
};

type StoreState = {
  data: UserSettings | null;
  loading: boolean;
  error: Error | null;
};

let state: StoreState = {
  data: null,
  loading: false,
  error: null,
};

let inFlightFetch: Promise<UserSettings> | null = null;
// Requests, cache updates, and clears supersede all earlier requests.
let cacheVersion = 0;
const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((listener) => listener());
}

export async function fetchUserSettings(force = false): Promise<UserSettings> {
  if (state.data && !force) {
    return state.data;
  }
  if (inFlightFetch && !force) {
    return inFlightFetch;
  }

  const requestVersion = ++cacheVersion;
  state = {
    ...state,
    loading: true,
    error: force ? null : state.error,
  };
  emitChange();

  inFlightFetch = (async () => {
    try {
      const res = await fetch("/api/user/settings");
      if (!res.ok) {
        throw new Error(`Failed to fetch user settings (${res.status})`);
      }
      const json = (await res.json()) as UserSettings;
      if (requestVersion === cacheVersion) {
        state = {
          data: json,
          loading: false,
          error: null,
        };
      }
      return json;
    } catch (e) {
      const err =
        e instanceof Error ? e : new Error("Failed to fetch user settings");
      if (requestVersion === cacheVersion) {
        state = {
          data: null,
          loading: false,
          error: err,
        };
      }
      throw err;
    } finally {
      if (requestVersion === cacheVersion) {
        inFlightFetch = null;
        emitChange();
      }
    }
  })();

  return inFlightFetch;
}

export function updateCachedUserSettings(
  updater: UserSettings | ((prev: UserSettings | null) => UserSettings | null)
): void {
  const nextData =
    typeof updater === "function" ? updater(state.data) : updater;
  cacheVersion++;
  inFlightFetch = null;
  state = {
    ...state,
    data: nextData,
    loading: false,
    error: null,
  };
  emitChange();
}

export function clearUserSettingsCache(): void {
  cacheVersion++;
  state = {
    data: null,
    loading: false,
    error: null,
  };
  inFlightFetch = null;
  emitChange();
}

export function useUserSettings(
  options?: UseUserSettingsOptions
): UseUserSettingsResult {
  const enabled = options?.enabled ?? true;
  const [, setTick] = useState(0);

  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const refetch = useCallback(async () => {
    try {
      await fetchUserSettings(true);
    } catch {
      // Error is caught, state is updated, and listeners are notified
    }
  }, []);

  useEffect(() => {
    if (enabled && !state.data && !inFlightFetch) {
      void fetchUserSettings(false).catch(() => {});
    }
  }, [enabled]);

  return {
    data: state.data,
    loading: enabled ? state.loading || (!state.data && !state.error) : false,
    error: state.error,
    refetch,
  };
}
