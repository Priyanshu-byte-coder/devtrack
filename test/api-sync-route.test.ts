// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn(),
}));

vi.mock("@/lib/supabase-admin", () => ({
  isSupabaseAdminAvailable: true,
  supabaseAdmin: {
    from: vi.fn(),
  },
}));

vi.mock("@/lib/github-incremental-sync", () => ({
  getUserSyncStatusSummary: vi.fn(),
  syncUserGitHubIncremental: vi.fn(),
}));

vi.mock("@/lib/metrics-cache", () => ({
  invalidateUserMetricsCache: vi.fn(async () => {}),
}));

vi.mock("@/lib/github-accounts", () => ({
  getAllAccounts: vi.fn(),
}));

vi.mock("@/lib/resolve-metrics-account", () => ({
  resolveGitHubAccountCredentials: vi.fn(),
}));

vi.mock("@/lib/error-handler", () => ({
  logError: vi.fn(),
}));

import { GET, POST } from "@/app/api/sync/route";
import { getServerSession } from "@/lib/server-session";
import { resolveAppUser } from "@/lib/resolve-user";
import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  getUserSyncStatusSummary,
  syncUserGitHubIncremental,
} from "@/lib/github-incremental-sync";
import { GitHubSyncError } from "@/lib/github-sync-backoff";
import { invalidateUserMetricsCache } from "@/lib/metrics-cache";

describe("/api/sync route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getServerSession).mockResolvedValue({
      githubId: "1001",
      githubLogin: "octocat",
      accessToken: "gho_secret_token",
    } as never);
    vi.mocked(resolveAppUser).mockResolvedValue({ id: "app-user-1" });
    vi.mocked(getUserSyncStatusSummary).mockResolvedValue({
      status: "completed",
      inProgress: false,
      lastSyncedAt: "2026-12-10T12:00:00.000Z",
      nextRetryAt: null,
      rateLimitRemaining: 4995,
      rateLimitResetAt: null,
      lastError: null,
      lastErrorCode: null,
      totalItemsSynced: 12,
      checkpointsCount: 2,
      checkpoints: [],
    });
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(getServerSession).mockResolvedValue(null);

    const getRes = await GET(new NextRequest("http://localhost:3000/api/sync"));
    expect(getRes.status).toBe(401);

    const postRes = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );
    expect(postRes.status).toBe(401);
  });

  it("blocks access to unowned linked accountId on GET", async () => {
    vi.mocked(supabaseAdmin.from).mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    } as never);

    const res = await GET(
      new NextRequest("http://localhost:3000/api/sync?accountId=99999")
    );
    expect(res.status).toBe(404);
    expect(getUserSyncStatusSummary).not.toHaveBeenCalled();
  });

  it("returns user-scoped sync summary on GET without leaking tokens", async () => {
    const res = await GET(new NextRequest("http://localhost:3000/api/sync"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("completed");
    expect(body.totalItemsSynced).toBe(12);
    expect(JSON.stringify(body)).not.toContain("gho_secret_token");
  });

  it("returns 409 when a concurrent sync is already running", async () => {
    vi.mocked(syncUserGitHubIncremental).mockResolvedValue({
      notModified: false,
      reposChecked: 0,
      reposSynced: 0,
      commitsInserted: 0,
      partial: false,
      alreadySyncing: true,
      rateLimit: {
        remaining: 4990,
        resetAtEpoch: null,
        resetAt: null,
        retryAfterSeconds: null,
      },
      errors: [],
    });

    const res = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.alreadySyncing).toBe(true);
  });

  it("returns 429 with Retry-After when rate-limited", async () => {
    const resetEpoch = Math.ceil(Date.now() / 1000) + 120;
    vi.mocked(syncUserGitHubIncremental).mockRejectedValue(
      new GitHubSyncError(
        {
          category: "primary_rate_limit",
          retryable: true,
          statusCode: 429,
          code: "GITHUB_RATE_LIMITED",
          message: "GitHub API rate limit exceeded.",
          rateLimit: {
            remaining: 0,
            resetAtEpoch: resetEpoch,
            resetAt: new Date(resetEpoch * 1000),
            retryAfterSeconds: 120,
          },
        },
        new Date(resetEpoch * 1000)
      )
    );

    const res = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("120");
    const body = await res.json();
    expect(body.error).toBe("GITHUB_RATE_LIMITED");
  });

  it("returns 401 token_expired when GitHub rejects token", async () => {
    vi.mocked(syncUserGitHubIncremental).mockRejectedValue(
      new GitHubSyncError({
        category: "auth_error",
        retryable: false,
        statusCode: 401,
        code: "GITHUB_AUTH_ERROR",
        message: "GitHub authentication failed.",
        rateLimit: {
          remaining: null,
          resetAtEpoch: null,
          resetAt: null,
          retryAfterSeconds: null,
        },
      })
    );

    const res = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("token_expired");
  });

  it("invalidates user metrics cache when new commits are inserted", async () => {
    vi.mocked(syncUserGitHubIncremental).mockResolvedValue({
      notModified: false,
      reposChecked: 1,
      reposSynced: 1,
      commitsInserted: 4,
      partial: false,
      alreadySyncing: false,
      rateLimit: {
        remaining: 4990,
        resetAtEpoch: null,
        resetAt: null,
        retryAfterSeconds: null,
      },
      errors: [],
    });

    const res = await POST(
      new NextRequest("http://localhost:3000/api/sync", { method: "POST" })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.commitsInserted).toBe(4);
    expect(invalidateUserMetricsCache).toHaveBeenCalledWith("app-user-1");
    expect(invalidateUserMetricsCache).toHaveBeenCalledWith("octocat");
  });
});
