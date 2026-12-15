import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/user/pinned-repos/details/route";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  fetchPinnedRepoDetails: vi.fn(),
  supabaseSingle: vi.fn(),
  fromMock: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/pinned-repos", () => ({
  fetchPinnedRepoDetails: mocks.fetchPinnedRepoDetails,
}));

vi.mock("@/lib/supabase", () => {
  const queryBuilder = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn(async () => mocks.supabaseSingle()),
  };
  mocks.fromMock.mockReturnValue(queryBuilder);
  return {
    supabaseAdmin: {
      from: mocks.fromMock,
    },
  };
});

describe("GET /api/user/pinned-repos/details", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "octocat",
      accessToken: "gho_token",
    });
    mocks.supabaseSingle.mockResolvedValue({
      data: { pinned_repos: ["octocat/devtrack"] },
      error: null,
    });
    mocks.fetchPinnedRepoDetails.mockResolvedValue([
      {
        nameWithOwner: "octocat/devtrack",
        stars: 42,
      },
    ]);
  });

  it("returns 401 when unauthenticated or missing GitHub credentials", async () => {
    mocks.getServerSession.mockResolvedValueOnce(null);

    const res = await GET();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.fromMock).not.toHaveBeenCalled();
  });

  it("returns 401 token_expired when session.error is TokenRevoked", async () => {
    mocks.getServerSession.mockResolvedValueOnce({
      githubId: "gh-123",
      githubLogin: "octocat",
      accessToken: "gho_token",
      error: "TokenRevoked",
    });

    const res = await GET();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "token_expired" });
    expect(mocks.fromMock).not.toHaveBeenCalled();
  });

  it("returns empty pinnedRepos when user row is missing (PGRST116)", async () => {
    mocks.supabaseSingle.mockResolvedValueOnce({
      data: null,
      error: { code: "PGRST116", message: "No rows" },
    });

    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ pinnedRepos: [] });
    expect(mocks.fetchPinnedRepoDetails).not.toHaveBeenCalled();
  });

  it("returns 500 when Supabase returns a database error", async () => {
    mocks.supabaseSingle.mockResolvedValueOnce({
      data: null,
      error: { code: "42P01", message: "connection failed" },
    });

    const res = await GET();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: "Failed to load pinned repositories",
    });
  });

  it("returns empty pinnedRepos when user has no pinned repos", async () => {
    mocks.supabaseSingle.mockResolvedValueOnce({
      data: { pinned_repos: [] },
      error: null,
    });

    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ pinnedRepos: [] });
    expect(mocks.fetchPinnedRepoDetails).not.toHaveBeenCalled();
  });

  it("returns pinned repo details for authenticated user", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      pinnedRepos: [{ nameWithOwner: "octocat/devtrack", stars: 42 }],
    });
    expect(mocks.fetchPinnedRepoDetails).toHaveBeenCalledWith(
      "octocat",
      ["octocat/devtrack"],
      "gho_token",
      "owner"
    );
  });

  it("preserves 429 and Retry-After when GitHub rate limit is hit", async () => {
    mocks.fetchPinnedRepoDetails.mockRejectedValueOnce(
      new GitHubRateLimitError(new Date(Date.now() + 60_000), 60)
    );

    const res = await GET();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
  });

  it("returns 502 on unexpected GitHub fetch errors", async () => {
    mocks.fetchPinnedRepoDetails.mockRejectedValueOnce(new Error("ECONNRESET"));

    const res = await GET();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: "Failed to load pinned repositories",
    });
  });
});
