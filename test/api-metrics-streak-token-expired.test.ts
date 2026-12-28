/**
 * A revoked GitHub token has to reach the client as 401 token_expired, not 502
 * (#5447). The contribution calendar is the first call the streak endpoint
 * makes, and it used to throw a plain Error on a 401, so the route could not
 * tell "reconnect GitHub" apart from a real server failure.
 */
import "./setup";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/streak/route";
import { fetchContributionDays } from "@/lib/contribution-days";
import { GitHubAuthError } from "@/lib/github-fetch";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/metrics-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/metrics-cache")>();
  return {
    ...actual,
    isMetricsCacheBypassed: vi.fn(() => false),
    withMetricsCache: vi.fn(
      async (_options: unknown, callback: () => Promise<unknown>) => callback()
    ),
  };
});

function unauthorized(): Response {
  return new Response(JSON.stringify({ message: "Bad credentials" }), {
    status: 401,
  });
}

function streakRequest(): NextRequest {
  return new NextRequest("http://localhost/api/metrics/streak", {
    method: "GET",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getServerSession.mockResolvedValue({
    accessToken: "revoked-token",
    githubLogin: "octocat",
    githubId: "1",
  });
  mocks.resolveAppUser.mockResolvedValue(null);
  mocks.githubRequest.mockResolvedValue(unauthorized());
});

describe("revoked GitHub token", () => {
  it("raises GitHubAuthError from the contribution calendar request", async () => {
    await expect(
      fetchContributionDays("octocat", "revoked-token", {
        bypass: true,
        userId: "1",
      })
    ).rejects.toBeInstanceOf(GitHubAuthError);
  });

  it("answers the streak endpoint with 401 token_expired instead of 502", async () => {
    const res = await GET(streakRequest());

    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "token_expired" });
  });
});
