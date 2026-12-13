import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import SyncDataButton from "@/components/SyncDataButton";
import { resetSyncStatusCache } from "@/hooks/useSyncStatus";
import { registerDashboardRefresh } from "@/lib/dashboard-sync";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next-auth/react", () => ({
  useSession: vi.fn(() => ({ data: null, status: "unauthenticated" })),
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

beforeEach(() => {
  resetSyncStatusCache();
  vi.mocked(useSession).mockReturnValue({
    data: null,
    status: "unauthenticated",
  } as ReturnType<typeof useSession>);
});

afterEach(() => {
  cleanup();
  resetSyncStatusCache();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([false, true])(
  "waits for every widget before reporting failure=%s",
  async (fails) => {
    let finish!: () => void;
    const slow = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    const removeSlow = registerDashboardRefresh(slow);
    const removeFast = registerDashboardRefresh(async () => {
      if (fails) throw new Error("offline");
    });
    try {
      render(<SyncDataButton />);
      const button = screen.getByRole("button");
      await act(async () => {
        fireEvent.click(button);
        fireEvent.click(button);
      });
      expect(slow).toHaveBeenCalledTimes(1);
      expect(button).toBeDisabled();
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
      await act(async () => {
        finish();
      });
      expect(button).toBeEnabled();
      expect(toast.success).toHaveBeenCalledTimes(fails ? 0 : 1);
      expect(toast.error).toHaveBeenCalledTimes(fails ? 1 : 0);
    } finally {
      removeSlow();
      removeFast();
    }
  }
);

it("triggers incremental sync and awaits syncDashboard() when signed in, preserving partial warning toast", async () => {
  vi.mocked(useSession).mockReturnValue({
    data: { githubId: "1001", githubLogin: "octo" },
    status: "authenticated",
  } as unknown as ReturnType<typeof useSession>);

  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: "completed",
          inProgress: false,
          lastSyncedAt: "2026-12-10T12:00:00.000Z",
          nextRetryAt: null,
          rateLimitRemaining: 4999,
          rateLimitResetAt: null,
          lastError: null,
          lastErrorCode: null,
          totalItemsSynced: 5,
          checkpointsCount: 1,
        }),
        { status: 200 }
      )
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          synced: true,
          notModified: false,
          reposSynced: 1,
          commitsInserted: 2,
          errorsCount: 1,
          errors: [
            { repo: "octo/missing", code: "GITHUB_HTTP_404", message: "404" },
          ],
          summary: {
            status: "completed",
            inProgress: false,
            lastSyncedAt: "2026-12-10T12:05:00.000Z",
            nextRetryAt: null,
            rateLimitRemaining: 4997,
            rateLimitResetAt: null,
            lastError: null,
            lastErrorCode: null,
            totalItemsSynced: 7,
            checkpointsCount: 2,
          },
        }),
        { status: 200 }
      )
    );
  vi.stubGlobal("fetch", fetchMock);

  let finishWidget!: () => void;
  const widgetRefresh = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finishWidget = resolve;
      })
  );
  const unregister = registerDashboardRefresh(widgetRefresh);

  try {
    render(<SyncDataButton />);
    const button = screen.getByRole("button");

    await act(async () => {});

    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });

    const postCalls = fetchMock.mock.calls.filter(
      ([, init]) => (init as RequestInit | undefined)?.method === "POST"
    );
    expect(postCalls).toHaveLength(1);
    expect(widgetRefresh).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    expect(toast.warning).not.toHaveBeenCalled();

    await act(async () => {
      finishWidget();
    });

    expect(button).toBeEnabled();
    expect(toast.warning).toHaveBeenCalledWith("syncButton.partialToast");
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  } finally {
    unregister();
  }
});

it("does not run syncDashboard() when incremental sync fails with rate limit", async () => {
  vi.mocked(useSession).mockReturnValue({
    data: { githubId: "1001", githubLogin: "octo" },
    status: "authenticated",
  } as unknown as ReturnType<typeof useSession>);

  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: "completed",
          inProgress: false,
          lastSyncedAt: "2026-12-10T12:00:00.000Z",
          nextRetryAt: null,
          rateLimitRemaining: 100,
          rateLimitResetAt: null,
          lastError: null,
          lastErrorCode: null,
          totalItemsSynced: 5,
          checkpointsCount: 1,
        }),
        { status: 200 }
      )
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: "GITHUB_RATE_LIMITED",
          message: "Rate limit exceeded",
        }),
        { status: 429 }
      )
    );
  vi.stubGlobal("fetch", fetchMock);

  const widgetRefresh = vi.fn(async () => {});
  const unregister = registerDashboardRefresh(widgetRefresh);

  try {
    render(<SyncDataButton />);
    await act(async () => {});

    await act(async () => {
      fireEvent.click(screen.getByRole("button"));
    });

    expect(widgetRefresh).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("layoutBanners.rateLimitTitle");
    expect(toast.success).not.toHaveBeenCalled();
  } finally {
    unregister();
  }
});
