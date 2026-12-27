import "./setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { cacheSet, metricsCacheKey } from "@/lib/metrics-cache";

const {
  getServerSession,
  resolveAppUser,
  getAllAccounts,
  getAccountToken,
  collectAuthorCommits,
  collectGitHubSearch,
} = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  getAllAccounts: vi.fn(),
  getAccountToken: vi.fn(),
  collectAuthorCommits: vi.fn(),
  collectGitHubSearch: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({ getServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser }));
vi.mock("@/lib/github-accounts", () => ({ getAllAccounts, getAccountToken }));
vi.mock("@/lib/github-search", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/github-search")>()),
  collectAuthorCommits,
  collectGitHubSearch,
}));
vi.mock("@/lib/streak-data", () => ({
  loadStreakSettings: vi.fn().mockResolvedValue({
    timeZone: "UTC",
    freezeDates: new Set<string>(),
  }),
  fetchStreakDays: vi.fn().mockResolvedValue(new Set<string>()),
}));

// Intentionally use the real metrics cache, without Redis. A pass-through
// cache mock would miss the regression on the second ordinary request.
async function requestCombined() {
  const { GET } = await import("@/app/api/metrics/weekly-summary/route");
  const res = await GET(
    new NextRequest(
      "http://localhost/api/metrics/weekly-summary?accountId=combined"
    )
  );
  expect(res.status).toBe(200);
  return res.json();
}

function accountCommits(login: string) {
  return {
    items: [
      {
        commit: { author: { date: "2026-06-16T10:00:00Z" } },
        repository: { full_name: `org/${login}` },
      },
    ],
    total: 1,
    complete: true,
  };
}

describe("combined weekly-summary caching", () => {
  let caseId = 0;
  let primaryLogin: string;
  let linkedLogin: string;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-06-17T12:00:00Z"));

    // Distinct cache scopes prevent one scenario from serving another's data.
    caseId++;
    const primaryId = String(100 + caseId * 2);
    const linkedId = String(101 + caseId * 2);
    primaryLogin = `primary-${caseId}`;
    linkedLogin = `linked-${caseId}`;
    getServerSession.mockResolvedValue({
      githubId: primaryId,
      githubLogin: primaryLogin,
      accessToken: "primary-token",
    });
    resolveAppUser.mockResolvedValue({ id: `summary-user-${caseId}` });
    getAllAccounts.mockResolvedValue([
      {
        githubId: primaryId,
        githubLogin: primaryLogin,
        token: "primary-token",
      },
      { githubId: linkedId, githubLogin: linkedLogin, token: "linked-token" },
    ]);
    getAccountToken.mockResolvedValue("linked-token");
    collectAuthorCommits.mockImplementation(async (login: string) =>
      accountCommits(login)
    );
    collectGitHubSearch.mockResolvedValue({
      items: [],
      total: 0,
      complete: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["failed account request", "missing linked token"])(
    "retries an ordinary request after a %s and caches the recovered result",
    async (failure) => {
      let linkedFailure = true;
      if (failure === "missing linked token") {
        getAccountToken.mockResolvedValueOnce(null);
      } else {
        // Fail only the linked-account request; the primary summary is usable.
        collectAuthorCommits.mockImplementation(async (login: string) => {
          if (linkedFailure && login === linkedLogin) {
            throw new Error("Temporary GitHub failure");
          }
          return accountCommits(login);
        });
      }

      const partial = await requestCombined();
      expect(partial.commits.current).toBe(1);
      expect(partial.complete).toBe(false);
      expect(partial.partialReason).toBe(
        "Some linked accounts could not be loaded"
      );

      linkedFailure = false;
      const recovered = await requestCombined();
      expect(recovered.commits.current).toBe(2);
      expect(recovered.complete).toBe(true);
      expect(recovered).not.toHaveProperty("partialReason");
      expect(recovered).not.toHaveProperty("allAccountsLoaded");
      expect(recovered).not.toHaveProperty("summary");
      expect(getAccountToken).toHaveBeenCalledTimes(2);

      // A third normal request should serve the now-healthy combined cache.
      expect(await requestCombined()).toEqual(recovered);
      expect(getAccountToken).toHaveBeenCalledTimes(2);
    }
  );

  it("does not reuse an incomplete combined result cached by the previous version", async () => {
    const legacyKey = metricsCacheKey(
      `summary-user-${caseId}`,
      "weekly-summary",
      {
        accountId: "combined",
        v: 4,
        timeZone: "UTC",
        today: "2026-06-17",
      }
    );
    await cacheSet(
      legacyKey,
      {
        commits: { current: 1 },
        complete: false,
        partialReason: "Some linked accounts could not be loaded",
      },
      300
    );

    const result = await requestCombined();
    expect(result.commits.current).toBe(2);
    expect(result.complete).toBe(true);
    expect(getAccountToken).toHaveBeenCalledTimes(1);
  });

  it("still caches incomplete search results if all linked accounts loaded", async () => {
    collectGitHubSearch.mockResolvedValue({
      items: [],
      total: 1001,
      complete: false,
      partialReason: "GitHub Search limits results to 1,000 items",
    });

    const limited = await requestCombined();
    expect(limited.commits.current).toBe(2);
    expect(limited.complete).toBe(false);
    expect(limited.partialReason).toBe(
      "GitHub Search limits results to 1,000 items"
    );
    expect(await requestCombined()).toEqual(limited);
    expect(getAccountToken).toHaveBeenCalledTimes(1);
  });
});
