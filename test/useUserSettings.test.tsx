import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  useUserSettings,
  fetchUserSettings,
  updateCachedUserSettings,
  clearUserSettingsCache,
  UserSettings,
} from "../src/hooks/useUserSettings";

const mockSettings: UserSettings = {
  id: "u1",
  github_login: "gh",
  bio: "bio",
  is_public: true,
  leaderboard_opt_in: true,
  weekly_digest_opt_in: false,
  pinned_repos: ["repo1"],
  has_wakatime_key: false,
  discord_webhook_url: null,
  timezone: "UTC",
  webhook_url: null,
  discord_muted_until: null,
  preferred_locale: "en",
  seen_onboarding: true,
  public_since: "2026-01-01T00:00:00Z",
};

function deferredResponse() {
  let resolve!: (response: Response) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {
    promise,
    resolve: (settings: UserSettings) =>
      resolve(new Response(JSON.stringify(settings))),
    reject,
  };
}

describe("useUserSettings", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearUserSettingsCache();
  });

  describe("overlapping requests", () => {
    it.each(["success", "failure"])(
      "ignores an older %s after a newer request succeeds",
      async (outcome) => {
        const older = deferredResponse();
        const newer = deferredResponse();
        const fetchMock = vi
          .fn()
          .mockReturnValueOnce(older.promise)
          .mockReturnValueOnce(newer.promise);
        vi.stubGlobal("fetch", fetchMock);
        const { result } = renderHook(() =>
          useUserSettings({ enabled: false })
        );
        const staleSettings = { ...mockSettings, is_public: false };
        const staleError = new Error("Older request failed");
        let first!: Promise<UserSettings | Error>;
        let second!: Promise<UserSettings>;
        act(() => {
          first = fetchUserSettings().catch((error: Error) => error);
          second = fetchUserSettings(true);
        });

        await act(async () => {
          newer.resolve(mockSettings);
          await second;
        });
        await act(async () => {
          if (outcome === "success") older.resolve(staleSettings);
          else older.reject(staleError);
          expect(await first).toEqual(
            outcome === "success" ? staleSettings : staleError
          );
        });

        expect(result.current.data).toEqual(mockSettings);
        expect(result.current.error).toBeNull();
        expect(await fetchUserSettings()).toEqual(mockSettings);
        expect(fetchMock).toHaveBeenCalledTimes(2);
      }
    );

    it.each(["success", "failure"])(
      "keeps the newer request loading and deduplicated when an older %s finishes first",
      async (outcome) => {
        const older = deferredResponse();
        const newer = deferredResponse();
        const fetchMock = vi
          .fn()
          .mockReturnValueOnce(older.promise)
          .mockReturnValueOnce(newer.promise);
        vi.stubGlobal("fetch", fetchMock);
        const { result } = renderHook(() => useUserSettings());
        let second!: Promise<UserSettings>;
        act(() => {
          second = fetchUserSettings(true);
        });

        await act(async () => {
          if (outcome === "success")
            older.resolve({ ...mockSettings, is_public: false });
          else older.reject(new Error("Older request failed"));
          await older.promise.catch(() => {});
        });

        // Record the state before settling the remaining request, so every
        // deferred request is drained even when a regression breaks assertions.
        const pendingState = result.current;
        let joined!: Promise<UserSettings | Error>;
        act(() => {
          joined = fetchUserSettings().catch((error: Error) => error);
        });
        await act(async () => {
          newer.resolve(mockSettings);
          await second;
          await joined;
        });

        expect(pendingState.loading).toBe(true);
        expect(pendingState.data).toBeNull();
        expect(pendingState.error).toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(await joined).toEqual(mockSettings);
        expect(result.current.data).toEqual(mockSettings);
        expect(result.current.loading).toBe(false);
      }
    );

    it("preserves the newest request's error when an older success arrives later", async () => {
      const older = deferredResponse();
      const newer = deferredResponse();
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockReturnValueOnce(older.promise)
          .mockReturnValueOnce(newer.promise)
      );
      const { result } = renderHook(() => useUserSettings({ enabled: false }));
      const latestError = new Error("Newest request failed");
      let first!: Promise<UserSettings>;
      let second!: Promise<UserSettings | Error>;
      act(() => {
        first = fetchUserSettings();
        second = fetchUserSettings(true).catch((error: Error) => error);
      });
      await act(async () => {
        newer.reject(latestError);
        expect(await second).toBe(latestError);
      });
      await act(async () => {
        older.resolve(mockSettings);
        await first;
      });
      expect(result.current.data).toBeNull();
      expect(result.current.error).toBe(latestError);
    });
  });

  describe("cache invalidation", () => {
    it.each([
      ["value", "success"],
      ["value", "failure"],
      ["updater", "success"],
      ["updater", "failure"],
    ])(
      "preserves a cached %s update after a pending %s",
      async (update, outcome) => {
        const pending = deferredResponse();
        const fetchMock = vi.fn().mockReturnValueOnce(pending.promise);
        vi.stubGlobal("fetch", fetchMock);
        updateCachedUserSettings(mockSettings);
        const { result } = renderHook(() => useUserSettings());
        const updatedSettings = { ...mockSettings, pinned_repos: ["repo2"] };
        let request!: Promise<UserSettings | Error>;
        act(() => {
          request = fetchUserSettings(true).catch((error: Error) => error);
        });
        act(() => {
          updateCachedUserSettings(
            update === "value"
              ? updatedSettings
              : (prev) => (prev ? { ...prev, pinned_repos: ["repo2"] } : prev)
          );
        });
        const updatedState = result.current;
        await act(async () => {
          if (outcome === "success") pending.resolve(mockSettings);
          else pending.reject(new Error("Pending request failed"));
          await request;
        });

        expect(updatedState.loading).toBe(false);
        expect(result.current.data).toEqual(updatedSettings);
        expect(result.current.error).toBeNull();
        expect(await fetchUserSettings()).toEqual(updatedSettings);
        expect(fetchMock).toHaveBeenCalledTimes(1);
      }
    );

    it.each(["success", "failure"])(
      "keeps a cleared cache empty after a pending %s",
      async (outcome) => {
        const pending = deferredResponse();
        const fresh = deferredResponse();
        const fetchMock = vi
          .fn()
          .mockReturnValueOnce(pending.promise)
          .mockReturnValueOnce(fresh.promise);
        vi.stubGlobal("fetch", fetchMock);
        const { result } = renderHook(() =>
          useUserSettings({ enabled: false })
        );
        let request!: Promise<UserSettings | Error>;
        act(() => {
          request = fetchUserSettings().catch((error: Error) => error);
          clearUserSettingsCache();
        });
        await act(async () => {
          if (outcome === "success") pending.resolve(mockSettings);
          else pending.reject(new Error("Pending request failed"));
          await request;
        });
        const clearedState = result.current;
        const freshSettings = { ...mockSettings, id: "u2" };
        await act(async () => {
          const next = fetchUserSettings();
          fresh.resolve(freshSettings);
          await next;
        });

        expect(clearedState.data).toBeNull();
        expect(clearedState.error).toBeNull();
        expect(result.current.data).toEqual(freshSettings);
        expect(fetchMock).toHaveBeenCalledTimes(2);
      }
    );

    it.each(["clear", "null update"])(
      "deduplicates a new request after a %s even when the invalidated request settles",
      async (invalidation) => {
        const older = deferredResponse();
        const newer = deferredResponse();
        const fetchMock = vi
          .fn()
          .mockReturnValueOnce(older.promise)
          .mockReturnValueOnce(newer.promise);
        vi.stubGlobal("fetch", fetchMock);
        const first = fetchUserSettings();
        if (invalidation === "clear") clearUserSettingsCache();
        else updateCachedUserSettings(() => null);
        const second = fetchUserSettings();
        older.resolve({ ...mockSettings, id: "old" });
        await first;
        const joined = fetchUserSettings().catch((error: Error) => error);
        newer.resolve(mockSettings);
        await second;

        expect(await joined).toEqual(mockSettings);
        expect(await second).toEqual(mockSettings);
        expect(await fetchUserSettings()).toEqual(mockSettings);
        expect(fetchMock).toHaveBeenCalledTimes(2);
      }
    );
  });

  it("sets data on success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => mockSettings,
      } as any)
    );

    const { result } = renderHook(() => useUserSettings());

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBe(null);
    expect(result.current.data?.id).toBe("u1");
  });

  it("sets error on failed fetch", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 500 } as any)
    );

    const { result } = renderHook(() => useUserSettings());

    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBe(null);
    expect(result.current.error).toBeInstanceOf(Error);
  });

  it("refetch updates data", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ...mockSettings, id: "initial" }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ...mockSettings, id: "u2" }),
      } as any);

    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useUserSettings());

    // Wait for initial mount fetch
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(result.current.data?.id).toBe("initial");

    await act(async () => {
      await result.current.refetch();
    });
    expect(result.current.data?.id).toBe("u2");
  });

  it("shares one in-flight GET request between multiple concurrent consumers", async () => {
    let resolveFetch: (val: any) => void;
    const fetchPromise = new Promise((resolve) => {
      resolveFetch = resolve;
    });

    const fetchMock = vi.fn().mockReturnValue(fetchPromise);
    vi.stubGlobal("fetch", fetchMock);

    // Mount Consumer A (e.g. AppShell)
    const { result: consumerA } = renderHook(() => useUserSettings());
    // Mount Consumer B (e.g. TopRepos)
    const { result: consumerB } = renderHook(() => useUserSettings());

    // Both should be in loading state
    expect(consumerA.current.loading).toBe(true);
    expect(consumerB.current.loading).toBe(true);

    // Exactly one GET /api/user/settings request fired
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/user/settings");

    // Resolve the in-flight fetch
    await act(async () => {
      resolveFetch!({
        ok: true,
        status: 200,
        json: async () => mockSettings,
      });
      await new Promise((r) => setTimeout(r, 0));
    });

    // Both consumers received the exact same data without duplicate requests
    expect(consumerA.current.loading).toBe(false);
    expect(consumerB.current.loading).toBe(false);
    expect(consumerA.current.data?.id).toBe("u1");
    expect(consumerB.current.data?.id).toBe("u1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns cached data to subsequent consumers without re-fetching", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockSettings,
    } as any);
    vi.stubGlobal("fetch", fetchMock);

    // Mount first consumer
    const { result: firstConsumer } = renderHook(() => useUserSettings());

    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(firstConsumer.current.data?.id).toBe("u1");

    // Mount second consumer afterwards
    const { result: secondConsumer } = renderHook(() => useUserSettings());

    // Should immediately have data with 0 extra network calls
    expect(secondConsumer.current.data?.id).toBe("u1");
    expect(secondConsumer.current.loading).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refetch notifies and updates all subscribed consumers", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ...mockSettings, bio: "initial bio" }),
      } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ...mockSettings, bio: "updated bio" }),
      } as any);

    vi.stubGlobal("fetch", fetchMock);

    const { result: consumerA } = renderHook(() => useUserSettings());
    const { result: consumerB } = renderHook(() => useUserSettings());

    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(consumerA.current.data?.bio).toBe("initial bio");
    expect(consumerB.current.data?.bio).toBe("initial bio");

    // Consumer A triggers refetch
    await act(async () => {
      await consumerA.current.refetch();
    });

    // Both Consumer A and Consumer B reflect the updated data
    expect(consumerA.current.data?.bio).toBe("updated bio");
    expect(consumerB.current.data?.bio).toBe("updated bio");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("updateCachedUserSettings updates shared state across all consumers without network calls", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockSettings,
    } as any);
    vi.stubGlobal("fetch", fetchMock);

    const { result: consumerA } = renderHook(() => useUserSettings());
    const { result: consumerB } = renderHook(() => useUserSettings());

    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Optimistically update pinned repos (e.g. from TopRepos togglePin)
    act(() => {
      updateCachedUserSettings((prev) =>
        prev ? { ...prev, pinned_repos: ["repo1", "repo2"] } : prev
      );
    });

    expect(consumerA.current.data?.pinned_repos).toEqual(["repo1", "repo2"]);
    expect(consumerB.current.data?.pinned_repos).toEqual(["repo1", "repo2"]);
    // Still only 1 network call
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("allows retry after a failed request", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500 } as any)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockSettings,
      } as any);

    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useUserSettings());

    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.data).toBe(null);

    // Retry via refetch
    await act(async () => {
      await result.current.refetch();
    });

    expect(result.current.error).toBe(null);
    expect(result.current.data?.id).toBe("u1");
  });

  it("respects enabled: false option and does not fetch on mount", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useUserSettings({ enabled: false }));

    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBe(null);
  });
});
