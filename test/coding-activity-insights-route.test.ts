import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  getSessionWithToken,
  getAllAccounts,
  resolveAppUser,
  collectAuthorCommits,
} = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  getAllAccounts: vi.fn(),
  resolveAppUser: vi.fn(),
  collectAuthorCommits: vi.fn(),
}));

vi.mock("@/lib/get-session-token", () => ({ getSessionWithToken }));
vi.mock("@/lib/github-accounts", () => ({
  getAllAccounts,
  getAccountToken: vi.fn(),
}));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser }));
vi.mock("@/lib/github-search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-search")>();
  return {
    ...actual,
    collectAuthorCommits,
    requireUnthrottled: (result: unknown) => result,
  };
});
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: {} }));

import { GET } from "@/app/api/metrics/coding-activity-insights/route";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const accounts = [
  { token: "t1", githubId: "1", githubLogin: "alice" },
  { token: "t2", githubId: "2", githubLogin: "bob" },
];

const withCommit = {
  items: [{ commit: { author: { date: "2026-12-01T10:00:00Z" } } }],
};
const throttled = () => new GitHubRateLimitError(new Date(Date.now() + 60_000));

function combinedRequest() {
  return new NextRequest(
    "http://localhost/api/metrics/coding-activity-insights?accountId=combined&timeZone=UTC&refresh=true"
  );
}

describe("GET /api/metrics/coding-activity-insights (combined)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getSessionWithToken.mockResolvedValue({
      session: { githubLogin: "alice", githubId: "1" },
      accessToken: "t1",
    });
    resolveAppUser.mockResolvedValue({ id: "user-1" });
    getAllAccounts.mockResolvedValue(accounts);
  });

  it("preserves the 429 and Retry-After when every account is rate-limited", async () => {
    collectAuthorCommits.mockRejectedValue(throttled());

    const res = await GET(combinedRequest());

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).not.toBeNull();
  });

  it("flags partial data when one account loads and the other is throttled", async () => {
    collectAuthorCommits.mockImplementation(async (login: string) => {
      if (login === "alice") return { items: [] };
      throw throttled();
    });

    const res = await GET(combinedRequest());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.accountsLoaded).toBe(1);
    expect(body.accountsTotal).toBe(2);
    expect(body.recommendations).toBeUndefined();
  });

  it("keeps recommendations when every account loads", async () => {
    collectAuthorCommits.mockResolvedValue(withCommit);

    const res = await GET(combinedRequest());
    const body = await res.json();

    expect(body.accountsLoaded).toBe(2);
    expect(body.accountsTotal).toBe(2);
    expect(body.recommendations?.length).toBeGreaterThan(0);
  });
});
