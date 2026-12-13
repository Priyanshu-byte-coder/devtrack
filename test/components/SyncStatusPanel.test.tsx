import { useState } from "react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import enMessages from "../../messages/en.json";
import SyncStatusPanel from "@/components/SyncStatusPanel";
import SyncDataButton from "@/components/SyncDataButton";
import { resetSyncStatusCache } from "@/hooks/useSyncStatus";
import { AccountContext } from "@/components/AccountContext";

const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { githubId: "1001", githubLogin: "octo" } }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

function renderWithProviders(ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <AccountContext.Provider
        value={{ selectedAccount: null, setSelectedAccount: () => {} }}
      >
        {ui}
      </AccountContext.Provider>
    </NextIntlClientProvider>
  );
}

describe("SyncStatusPanel & SyncDataButton", () => {
  beforeEach(() => {
    resetSyncStatusCache();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders empty state and triggers incremental sync on button click", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "idle",
            inProgress: false,
            lastSyncedAt: null,
            nextRetryAt: null,
            rateLimitRemaining: null,
            rateLimitResetAt: null,
            lastError: null,
            lastErrorCode: null,
            totalItemsSynced: 0,
            checkpointsCount: 0,
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            synced: true,
            notModified: false,
            commitsInserted: 3,
            summary: {
              status: "completed",
              inProgress: false,
              lastSyncedAt: "2026-12-10T12:00:00.000Z",
              nextRetryAt: null,
              rateLimitRemaining: 4990,
              rateLimitResetAt: null,
              lastError: null,
              lastErrorCode: null,
              totalItemsSynced: 3,
              checkpointsCount: 1,
            },
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<SyncStatusPanel />);

    await waitFor(() => {
      expect(screen.getByText("Not synced")).toBeInTheDocument();
      expect(screen.getByText("No incremental sync yet")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Sync now/i }));

    await waitFor(() => {
      expect(screen.getByText("Synced")).toBeInTheDocument();
      expect(screen.getByText("3 commits indexed")).toBeInTheDocument();
    });
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("displays rate-limited state and retry timestamp", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "rate_limited",
            inProgress: false,
            lastSyncedAt: "2026-12-10T11:00:00.000Z",
            nextRetryAt: "2026-12-10T12:30:00.000Z",
            rateLimitRemaining: 0,
            rateLimitResetAt: "2026-12-10T12:30:00.000Z",
            lastError: "GitHub rate limit exceeded",
            lastErrorCode: "GITHUB_RATE_LIMITED",
            totalItemsSynced: 10,
            checkpointsCount: 2,
          }),
          { status: 200 }
        )
      )
    );

    renderWithProviders(<SyncStatusPanel />);

    await waitFor(() => {
      expect(screen.getByText("Rate limited")).toBeInTheDocument();
      expect(screen.getByText(/Retry scheduled at/i)).toBeInTheDocument();
    });
  });

  it("displays error state without exposing tokens", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "error",
            inProgress: false,
            lastSyncedAt: null,
            nextRetryAt: null,
            rateLimitRemaining: null,
            rateLimitResetAt: null,
            lastError: "GitHub authentication failed or token expired.",
            lastErrorCode: "GITHUB_AUTH_ERROR",
            totalItemsSynced: 0,
            checkpointsCount: 1,
          }),
          { status: 200 }
        )
      )
    );

    renderWithProviders(<SyncStatusPanel />);

    await waitFor(() => {
      expect(screen.getByText("Sync failed")).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent(
        "GitHub authentication failed or token expired."
      );
    });
  });

  it("coalesces initial GET /api/sync when SyncDataButton and SyncStatusPanel mount together", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "completed",
          inProgress: false,
          lastSyncedAt: "2026-12-10T12:00:00.000Z",
          nextRetryAt: null,
          rateLimitRemaining: 4900,
          rateLimitResetAt: null,
          lastError: null,
          lastErrorCode: null,
          totalItemsSynced: 5,
          checkpointsCount: 1,
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(
      <>
        <SyncDataButton />
        <SyncStatusPanel />
      </>
    );

    await waitFor(() => {
      expect(screen.getByText("Synced")).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("shows clean completion/up-to-date toasts even when an isolated repo has a historical error, and shows rate-limit/401 errors accurately", async () => {
    const fetchMock = vi
      .fn()
      // Initial GET /api/sync reports completed account with 1 isolated repo failure in checkpoints
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "completed",
            inProgress: false,
            lastSyncedAt: "2026-12-10T12:00:00.000Z",
            nextRetryAt: null,
            rateLimitRemaining: 4900,
            rateLimitResetAt: null,
            lastError: null,
            lastErrorCode: null,
            totalItemsSynced: 5,
            failedReposCount: 1,
            checkpointsCount: 2,
            checkpoints: [
              {
                repoFullName: "octo/missing",
                resourceType: "commits",
                status: "error",
                itemsSynced: 0,
                lastSyncedAt: null,
                nextRetryAt: null,
                lastError: "GitHub API request failed permanently (404).",
                lastErrorCode: "GITHUB_HTTP_404",
                hasCursor: false,
                hasEtag: false,
              },
            ],
          }),
          { status: 200 }
        )
      )
      // Manual POST /api/sync returns 304 clean attempt with 0 errors
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            synced: true,
            notModified: true,
            reposSynced: 0,
            commitsInserted: 0,
            errorsCount: 0,
            summary: {
              status: "completed",
              inProgress: false,
              lastSyncedAt: "2026-12-10T12:00:00.000Z",
              nextRetryAt: null,
              rateLimitRemaining: 4900,
              rateLimitResetAt: null,
              lastError: null,
              lastErrorCode: null,
              totalItemsSynced: 5,
              checkpointsCount: 2,
            },
          }),
          { status: 200 }
        )
      )
      // Next click hits 429 rate limit
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "GITHUB_RATE_LIMITED",
            message: "Rate limit reached",
          }),
          { status: 429 }
        )
      );

    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<SyncStatusPanel />);

    await waitFor(() => {
      expect(screen.getByText("Synced")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /sync now/i }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledTimes(1);
    });
    expect(toast.error).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /sync now/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledTimes(1);
    });
  });

  it("clears previous account status immediately when switching to an uncached account and prevents stale polling", async () => {
    let resolveAccount2!: (value: Response) => void;
    const account2Promise = new Promise<Response>((resolve) => {
      resolveAccount2 = resolve;
    });

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("accountId=acc-2")) {
        return account2Promise;
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            status: "syncing",
            inProgress: true,
            lastSyncedAt: "2026-12-10T12:00:00.000Z",
            nextRetryAt: null,
            rateLimitRemaining: 4500,
            rateLimitResetAt: null,
            lastError: null,
            lastErrorCode: null,
            totalItemsSynced: 42,
            checkpointsCount: 1,
          }),
          { status: 200 }
        )
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    function AccountSwitcherHarness() {
      const [selectedAccount, setSelectedAccount] = useState<string | null>(
        "acc-1"
      );
      return (
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <AccountContext.Provider
            value={{ selectedAccount, setSelectedAccount }}
          >
            <SyncStatusPanel />
            <button type="button" onClick={() => setSelectedAccount("acc-2")}>
              Switch Account
            </button>
          </AccountContext.Provider>
        </NextIntlClientProvider>
      );
    }

    render(<AccountSwitcherHarness />);

    await waitFor(() => {
      expect(screen.getByText("42 commits indexed")).toBeInTheDocument();
      expect(screen.getAllByText("Syncing...").length).toBeGreaterThanOrEqual(
        1
      );
    });

    const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
    setIntervalSpy.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "Switch Account" }));

    // Account A's data must vanish immediately while uncached Account B is loading
    await waitFor(() => {
      expect(screen.getByText("Checking sync status...")).toBeInTheDocument();
    });
    expect(screen.queryByText("42 commits indexed")).not.toBeInTheDocument();
    const pollIntervalCalls = setIntervalSpy.mock.calls.filter(
      ([, delay]) => delay === 3_000
    );
    expect(pollIntervalCalls).toHaveLength(0);

    // Only one GET should be issued for acc-2 while loading (no polling interval firing)
    const acc2Calls = fetchMock.mock.calls.filter(([u]) =>
      String(u).includes("accountId=acc-2")
    );
    expect(acc2Calls).toHaveLength(1);

    await act(async () => {
      resolveAccount2(
        new Response(
          JSON.stringify({
            status: "completed",
            inProgress: false,
            lastSyncedAt: "2026-12-11T09:00:00.000Z",
            nextRetryAt: null,
            rateLimitRemaining: 4990,
            rateLimitResetAt: null,
            lastError: null,
            lastErrorCode: null,
            totalItemsSynced: 3,
            checkpointsCount: 1,
          }),
          { status: 200 }
        )
      );
    });

    await waitFor(() => {
      expect(screen.getByText("3 commits indexed")).toBeInTheDocument();
      expect(screen.getByText("Synced")).toBeInTheDocument();
    });
    setIntervalSpy.mockRestore();
  });

  it("shows a warning toast on active partial-error sync without letting historical errors trigger warnings on clean runs", async () => {
    const fetchMock = vi
      .fn()
      // Initial GET: healthy account with no errors
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: "completed",
            inProgress: false,
            lastSyncedAt: "2026-12-10T12:00:00.000Z",
            nextRetryAt: null,
            rateLimitRemaining: 4990,
            rateLimitResetAt: null,
            lastError: null,
            lastErrorCode: null,
            totalItemsSynced: 5,
            checkpointsCount: 2,
          }),
          { status: 200 }
        )
      )
      // Manual sync #1: 1 healthy repo synced AND 1 repo errored during THIS run
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            synced: true,
            notModified: false,
            reposSynced: 1,
            commitsInserted: 2,
            errorsCount: 1,
            errors: [
              {
                repo: "octo/missing",
                code: "GITHUB_HTTP_404",
                message: "Not Found",
              },
            ],
            summary: {
              status: "completed",
              inProgress: false,
              lastSyncedAt: "2026-12-11T10:00:00.000Z",
              nextRetryAt: null,
              rateLimitRemaining: 4988,
              rateLimitResetAt: null,
              lastError: null,
              lastErrorCode: null,
              totalItemsSynced: 7,
              failedReposCount: 1,
              checkpointsCount: 2,
            },
          }),
          { status: 200 }
        )
      )
      // Manual sync #2: clean 304 (old 404 repo still in checkpoints, errorsCount: 0)
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            synced: true,
            notModified: true,
            reposSynced: 0,
            commitsInserted: 0,
            errorsCount: 0,
            errors: [],
            summary: {
              status: "completed",
              inProgress: false,
              lastSyncedAt: "2026-12-11T10:00:00.000Z",
              nextRetryAt: null,
              rateLimitRemaining: 4988,
              rateLimitResetAt: null,
              lastError: null,
              lastErrorCode: null,
              totalItemsSynced: 7,
              failedReposCount: 1,
              checkpointsCount: 2,
            },
          }),
          { status: 200 }
        )
      );

    vi.stubGlobal("fetch", fetchMock);

    renderWithProviders(<SyncStatusPanel />);
    await waitFor(() => {
      expect(screen.getByText("Synced")).toBeInTheDocument();
    });

    // Click #1 -> partial warning toast (neither all-clear success nor fatal error)
    fireEvent.click(screen.getByRole("button", { name: /sync now/i }));
    await waitFor(() => {
      expect(toast.warning).toHaveBeenCalledTimes(1);
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();

    // Click #2 -> clean 304 -> clean success toast (not warning!)
    fireEvent.click(screen.getByRole("button", { name: /sync now/i }));
    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledTimes(1);
    });
    expect(toast.warning).toHaveBeenCalledTimes(1);
  });
});
