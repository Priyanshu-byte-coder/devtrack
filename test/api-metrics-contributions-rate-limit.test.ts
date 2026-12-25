import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  getAllAccounts: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/supabase-admin", () => ({
  isSupabaseAdminAvailable: true,
}));
vi.mock("@/lib/github-accounts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-accounts")>();
  return {
    ...actual,
    getAllAccounts: mocks.getAllAccounts,
  };
});
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

describe("GET /api/metrics/contributions — rate-limit precedence over auth errors", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const { resetCommitTimelines } = await import("@/lib/github-search");
    resetCommitTimelines();
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-rl" });
    mocks.supabaseFrom.mockImplementation(() => {
      const chain = {
        eq: () => chain,
        single: vi.fn().mockResolvedValue({
          data: { organizations_config: {} },
          error: null,
        }),
      };
      return { select: () => chain };
    });
  });

  it("preserves 429 with Retry-After over 401 token_expired in combined mode", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-rl-primary",
      githubLogin: "alice",
      accessToken: "tok-rl-auth",
    });
    mocks.getAllAccounts.mockResolvedValue([
      { githubId: "gh-rl-1", githubLogin: "alice", token: "tok-rl-auth" },
      { githubId: "gh-rl-2", githubLogin: "alice-work", token: "tok-rl-429" },
    ]);
    mocks.githubRequest.mockImplementation(async (_url, init) => {
      const auth = new Headers(init?.headers).get("authorization");
      if (auth === "Bearer tok-rl-429") {
        throw new GitHubRateLimitError(new Date(Date.now() + 120_000), 120);
      }
      return new Response(JSON.stringify({ message: "Bad credentials" }), {
        status: 401,
      });
    });

    const { GET } = await import("@/app/api/metrics/contributions/route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/contributions?days=30&accountId=combined&refresh=true"
      )
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("120");
  });

  it("returns 429 with Retry-After on single-account rate limits", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-rl-single",
      githubLogin: "alice",
      accessToken: "token",
    });
    mocks.githubRequest.mockRejectedValue(
      new GitHubRateLimitError(new Date(Date.now() + 60_000), 60)
    );

    const { GET } = await import("@/app/api/metrics/contributions/route");
    const res = await GET(
      new NextRequest(
        "http://localhost/api/metrics/contributions?days=30&refresh=true"
      )
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
  });
});
