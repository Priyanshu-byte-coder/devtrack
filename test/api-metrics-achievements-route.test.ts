import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/achievements/route";

const mocks = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  resolveAppUser: vi.fn(),
  syncGitHubAchievementsForUser: vi.fn(),
}));

vi.mock("@/lib/get-session-token", () => ({
  getSessionWithToken: mocks.getSessionWithToken,
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/github-achievements", () => ({
  syncGitHubAchievementsForUser: mocks.syncGitHubAchievementsForUser,
}));

const sessionData = {
  session: {
    githubId: "gh-12345",
    githubLogin: "octocat",
  },
  accessToken: "github-token",
};

const achievementsResult = {
  achievements: [
    {
      slug: "pull-shark",
      title: "Pull Shark",
      description: "Opened pull requests that were merged.",
      imageUrl: "https://github.githubassets.com/images/pull-shark.png",
      url: "https://github.com/octocat?achievement=pull-shark&tab=achievements",
    },
  ],
  syncedAt: "2026-11-27T10:00:00.000Z",
  error: null,
};

function request(query = "") {
  return new NextRequest(`http://localhost/api/metrics/achievements${query}`);
}

describe("GET /api/metrics/achievements", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSessionWithToken.mockResolvedValue(sessionData);
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-1" });
    mocks.syncGitHubAchievementsForUser.mockResolvedValue(achievementsResult);
  });

  it("returns 401 when there is no session", async () => {
    mocks.getSessionWithToken.mockResolvedValue(null);

    const res = await GET(request());

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.syncGitHubAchievementsForUser).not.toHaveBeenCalled();
  });

  it("returns 401 when the app user cannot be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);

    const res = await GET(request());

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.syncGitHubAchievementsForUser).not.toHaveBeenCalled();
  });

  it("returns the synced achievements for the authenticated user", async () => {
    const res = await GET(request());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(achievementsResult);
    expect(mocks.resolveAppUser).toHaveBeenCalledWith("gh-12345", "octocat");
    expect(mocks.syncGitHubAchievementsForUser).toHaveBeenCalledWith({
      userId: "user-uuid-1",
      githubId: "gh-12345",
      token: "github-token",
      force: false,
    });
  });

  it("forces a sync when the request asks to bypass the cache", async () => {
    await GET(request("?refresh=1"));

    expect(mocks.syncGitHubAchievementsForUser).toHaveBeenCalledWith(
      expect.objectContaining({ force: true })
    );
  });

  it("does not let request parameters select another account's achievements", async () => {
    await GET(request("?githubId=other-account&githubLogin=someone-else"));

    expect(mocks.syncGitHubAchievementsForUser).toHaveBeenCalledExactlyOnceWith({
      userId: "user-uuid-1", githubId: "gh-12345", token: "github-token", force: false,
    });
  });
});
