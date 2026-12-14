import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { POST } from "@/app/api/cron/sync/route";
import { validateCronRequest } from "@/lib/cron-auth";
import { supabaseAdmin } from "@/lib/supabase";
import { decryptTokenEdge } from "@/lib/crypto-edge";
import { syncGitHubAchievementsForUser } from "@/lib/github-achievements";

vi.mock("@/lib/cron-auth", () => ({
  validateCronRequest: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: vi.fn(),
  },
}));

vi.mock("@/lib/crypto-edge", () => ({
  decryptTokenEdge: vi.fn(),
}));

vi.mock("@/lib/github-achievements", () => ({
  syncGitHubAchievementsForUser: vi.fn(),
}));

vi.mock("@/lib/error-handler", () => ({
  logError: vi.fn(),
}));

function mockAccountsPages(pages: Array<{ data: unknown[]; error: null }>) {
  let call = 0;
  vi.mocked(supabaseAdmin.from).mockImplementation(
    () =>
      ({
        select: () => ({
          order: () => ({
            range: async () => pages[call++] ?? { data: [], error: null },
          }),
        }),
      }) as never
  );
}

describe("POST /api/cron/sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(validateCronRequest).mockReturnValue(null);
  });

  it("returns 401 when cron auth denies the request", async () => {
    vi.mocked(validateCronRequest).mockReturnValue(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    );

    const res = await POST(
      new Request("http://localhost:3000/api/cron/sync", { method: "POST" })
    );
    expect(res.status).toBe(401);
  });

  it("syncs accounts and reports success and failure counts", async () => {
    mockAccountsPages([
      {
        data: [
          {
            id: "link-1",
            user_id: "u1",
            github_id: "100",
            access_token_encrypted: "enc1",
            access_token_iv: "iv1",
          },
          {
            id: "link-2",
            user_id: "u1",
            github_id: "200",
            access_token_encrypted: "enc2",
            access_token_iv: "iv2",
          },
          {
            id: "link-3",
            user_id: "u2",
            github_id: "300",
            access_token_encrypted: "enc3",
            access_token_iv: "iv3",
          },
        ],
        error: null,
      },
      { data: [], error: null },
    ]);

    vi.mocked(decryptTokenEdge)
      .mockResolvedValueOnce("tok_1")
      .mockResolvedValueOnce("tok_2")
      .mockResolvedValueOnce("");
    vi.mocked(syncGitHubAchievementsForUser)
      .mockResolvedValueOnce({ achievements: [], syncedAt: null, error: null })
      .mockResolvedValueOnce({ achievements: [], syncedAt: null, error: "fetch failed" });

    const res = await POST(
      new Request("http://localhost:3000/api/cron/sync", { method: "POST" })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(syncGitHubAchievementsForUser).toHaveBeenCalledTimes(2);
    expect(syncGitHubAchievementsForUser).toHaveBeenCalledWith({
      userId: "u1", githubId: "100", linkedAccountId: "link-1", token: "tok_1", force: false,
    });
    expect(syncGitHubAchievementsForUser).toHaveBeenCalledWith({
      userId: "u1", githubId: "200", linkedAccountId: "link-2", token: "tok_2", force: false,
    });
    expect(body).toEqual({
      success: true,
      github: { success: 1, failure: 2 },
    });
  });
});
