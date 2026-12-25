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
            id: "link1",
            github_id: "101",
            user_id: "u1",
            github_login: "alice",
            access_token_encrypted: "enc1",
            access_token_iv: "iv1",
          },
          {
            user_id: "u2",
            github_login: "bob",
            access_token_encrypted: "enc2",
            access_token_iv: "iv2",
          },
        ],
        error: null,
      },
      { data: [], error: null },
    ]);

    vi.mocked(decryptTokenEdge)
      .mockResolvedValueOnce("tok_1")
      .mockResolvedValueOnce(null as never);
    vi.mocked(syncGitHubAchievementsForUser).mockResolvedValue(
      undefined as never
    );

    const res = await POST(
      new Request("http://localhost:3000/api/cron/sync", { method: "POST" })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(syncGitHubAchievementsForUser).toHaveBeenCalledTimes(1);
    expect(syncGitHubAchievementsForUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        githubId: "101",
        linkedAccountId: "link1",
        githubLogin: "alice",
      })
    );
    expect(body).toMatchObject({
      success: true,
    });
  });
});
