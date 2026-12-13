// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

vi.mock("@/lib/cron-auth", () => ({
  validateCronRequest: vi.fn(),
}));

vi.mock("@/lib/cron-batch", () => ({
  claimCronBatch: vi.fn(),
}));

vi.mock("@/lib/crypto", () => ({
  decryptToken: vi.fn(),
}));

vi.mock("@/lib/github-incremental-sync", () => ({
  syncUserGitHubIncremental: vi.fn(),
}));

vi.mock("@/lib/metrics-cache", () => ({
  invalidateUserMetricsCache: vi.fn(async () => {}),
}));

vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: {
    from: vi.fn(),
  },
}));

vi.mock("@/lib/error-handler", () => ({
  logError: vi.fn(),
}));

import { GET } from "@/app/api/cron/github-sync/route";
import { validateCronRequest } from "@/lib/cron-auth";
import { claimCronBatch } from "@/lib/cron-batch";
import { decryptToken } from "@/lib/crypto";
import { syncUserGitHubIncremental } from "@/lib/github-incremental-sync";
import { supabaseAdmin } from "@/lib/supabase-admin";

describe("GET /api/cron/github-sync", () => {
  const finishMock = vi.fn(async () => {});

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(validateCronRequest).mockReturnValue(null);
    vi.mocked(claimCronBatch).mockResolvedValue({
      cursor: null,
      finish: finishMock,
    });
  });

  it("denies unauthorized cron requests", async () => {
    vi.mocked(validateCronRequest).mockReturnValue(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    );

    const res = await GET(
      new Request("http://localhost:3000/api/cron/github-sync")
    );
    expect(res.status).toBe(401);
  });

  it("skips when another cron batch holds the lease", async () => {
    vi.mocked(claimCronBatch).mockResolvedValue(null);

    const res = await GET(
      new Request("http://localhost:3000/api/cron/github-sync")
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      skipped: true,
      reason: "Job already running",
    });
  });

  it("processes users incrementally and releases batch cursor", async () => {
    vi.mocked(supabaseAdmin.from).mockReturnValue({
      select: () => ({
        order: () => ({
          limit: async () => ({
            data: [
              {
                user_id: "u1",
                encrypted_token: "enc1",
                token_iv: "iv1",
                users: { github_id: "1001", github_login: "alice" },
              },
              {
                user_id: "u2",
                encrypted_token: "enc2",
                token_iv: "iv2",
                users: { github_id: "1002", github_login: "bob" },
              },
            ],
            error: null,
          }),
        }),
      }),
    } as never);

    vi.mocked(decryptToken)
      .mockReturnValueOnce("tok-alice")
      .mockReturnValueOnce(null);

    vi.mocked(syncUserGitHubIncremental).mockResolvedValue({
      notModified: false,
      reposChecked: 1,
      reposSynced: 1,
      commitsInserted: 2,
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

    const res = await GET(
      new Request("http://localhost:3000/api/cron/github-sync")
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      processed: 1,
      failed: 1,
      skipped: 0,
      commitsInserted: 2,
      hasMore: false,
    });
    expect(finishMock).toHaveBeenCalledWith(null);
  });

  it("stops within CRON_TIME_BUDGET_MS, persists cursor, and reports hasMore: true", async () => {
    vi.mocked(claimCronBatch).mockResolvedValue({
      cursor: "u0",
      finish: finishMock,
    });
    vi.mocked(supabaseAdmin.from).mockReturnValue({
      select: () => ({
        order: () => ({
          limit: () => ({
            gt: async () => ({
              data: [
                {
                  user_id: "u1",
                  encrypted_token: "enc1",
                  token_iv: "iv1",
                  users: { github_id: "1001", github_login: "alice" },
                },
                {
                  user_id: "u2",
                  encrypted_token: "enc2",
                  token_iv: "iv2",
                  users: { github_id: "1002", github_login: "bob" },
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
    } as never);

    vi.mocked(decryptToken).mockReturnValue("tok");
    let nowCall = 0;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => {
      nowCall++;
      // First call sets `started = 0`; after first user finishes, jump past 20s budget.
      return nowCall <= 2 ? 0 : 25_000;
    });

    vi.mocked(syncUserGitHubIncremental).mockResolvedValue({
      notModified: false,
      reposChecked: 1,
      reposSynced: 1,
      commitsInserted: 1,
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

    try {
      const res = await GET(
        new Request("http://localhost:3000/api/cron/github-sync")
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        processed: 1,
        failed: 0,
        skipped: 0,
        commitsInserted: 1,
        hasMore: true,
      });
      expect(finishMock).toHaveBeenCalledWith("u1");
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("returns 503 with error field when database query fails", async () => {
    vi.mocked(supabaseAdmin.from).mockReturnValue({
      select: () => ({
        order: () => ({
          limit: async () => ({
            data: null,
            error: { message: "connection failed" },
          }),
        }),
      }),
    } as never);

    const res = await GET(
      new Request("http://localhost:3000/api/cron/github-sync")
    );
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({ error: "Scheduled GitHub sync unavailable" });
    expect(finishMock).toHaveBeenCalledWith(null);
  });
});
