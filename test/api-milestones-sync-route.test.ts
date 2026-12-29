import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  syncMilestonesForUser: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/milestones-sync", () => ({
  syncMilestonesForUser: mocks.syncMilestonesForUser,
}));

import { POST } from "@/app/api/milestones/sync/route";

const mockSession = {
  accessToken: "gh_test_token",
  githubId: "12345",
  githubLogin: "testuser",
};

describe("POST /api/milestones/sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue(mockSession);
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.syncMilestonesForUser.mockResolvedValue({
      updated: 0,
      skipped: 0,
      skippedReasons: {},
    });
  });

  it("returns 401 when there is no session", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const res = await POST();

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.resolveAppUser).not.toHaveBeenCalled();
  });

  it("returns 401 when session has no githubId", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubLogin: "testuser",
      accessToken: "gh_test_token",
    });

    const res = await POST();

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
  });

  it("returns 401 when session has no accessToken", async () => {
    mocks.getServerSession.mockResolvedValue({
      githubId: "12345",
      githubLogin: "testuser",
    });

    const res = await POST();

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.syncMilestonesForUser).not.toHaveBeenCalled();
  });

  it("returns 404 when the user cannot be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);

    const res = await POST();

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "User not found" });
    expect(mocks.syncMilestonesForUser).not.toHaveBeenCalled();
  });

  it("syncs milestones for the authenticated user and returns the result", async () => {
    mocks.syncMilestonesForUser.mockResolvedValue({
      updated: 2,
      skipped: 1,
      skippedReasons: { "ms-3": "GitHub streak days incomplete" },
    });

    const res = await POST();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      updated: 2,
      skipped: 1,
      skippedReasons: { "ms-3": "GitHub streak days incomplete" },
    });
    expect(mocks.resolveAppUser).toHaveBeenCalledWith("12345", "testuser");
    expect(mocks.syncMilestonesForUser).toHaveBeenCalledWith(
      "user-1",
      "testuser",
      "gh_test_token"
    );
  });

  it("returns 429 with Retry-After on GitHub rate limit errors", async () => {
    const { GitHubRateLimitError } = await import("@/lib/github-rate-limit");
    mocks.syncMilestonesForUser.mockRejectedValue(
      new GitHubRateLimitError(new Date(Date.now() + 60_000), 60)
    );

    const res = await POST();

    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    const body = await res.json();
    expect(body.error).toBe("GITHUB_RATE_LIMITED");
    expect(body.rateLimit).toEqual(
      expect.objectContaining({ resetAt: expect.any(String) })
    );
  });

  it("returns 502 when sync fails for another reason", async () => {
    mocks.syncMilestonesForUser.mockRejectedValue(
      new Error("Failed to fetch milestones")
    );

    const res = await POST();

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Failed to fetch milestones" });
  });

  it("returns 502 with a fallback message for non-Error rejections", async () => {
    mocks.syncMilestonesForUser.mockRejectedValue(null);

    const res = await POST();

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Milestone sync failed" });
  });
});
