// @vitest-environment node
/**
 * When the lifetime query fails, the profile falls back to the last year's
 * totals. That version is shown but must not be cached.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// Like the real cache: keeps what resolves, never what throws.
vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => Promise<unknown>, keys: string[]) => {
    return async () => {
      const key = keys.join(":");
      if (!store.has(key)) store.set(key, await fn());
      return store.get(key);
    };
  },
}));
vi.mock("@/lib/github-app", () => ({
  resolveServerGitHubToken: vi.fn(async () => "token"),
}));
vi.mock("@/lib/github-request", () => ({ githubRequest: vi.fn() }));
vi.mock("@/lib/supabase-admin", () => ({
  isSupabaseAdminAvailable: () => false,
  supabaseAdmin: null,
}));

const { store } = vi.hoisted(() => ({ store: new Map<string, unknown>() }));

import { githubRequest } from "@/lib/github-request";
import { getGuestProfile } from "@/lib/guest-profile";

const user = {
  login: "octocat",
  name: null,
  bio: null,
  createdAt: "2015-01-01T00:00:00Z",
  followers: { totalCount: 0 },
  repositories: { totalCount: 0, nodes: [] },
  contributionsCollection: {
    contributionYears: [2025, 2026],
    totalCommitContributions: 10,
    totalPullRequestContributions: 1,
    totalPullRequestReviewContributions: 0,
    totalRepositoriesWithContributedCommits: 1,
    contributionCalendar: { totalContributions: 0, weeks: [] },
  },
};
const year = {
  totalCommitContributions: 500,
  totalPullRequestContributions: 5,
  totalPullRequestReviewContributions: 5,
};

const json = (body: unknown) => new Response(JSON.stringify(body));
let lifetimeFails = true;

beforeEach(() => {
  store.clear();
  vi.mocked(githubRequest).mockImplementation(async (url, init) => {
    if (!String(url).includes("graphql")) return json({ public_gists: 0 });
    if (!String(init?.body).includes("GuestLifetime"))
      return json({ data: { user } });
    return lifetimeFails
      ? json({ errors: [{ message: "Resource limits exceeded" }] })
      : json({ data: { user: { y2025: year, y2026: year } } });
  });
});

describe("getGuestProfile when the lifetime query fails", () => {
  it("shows the fallback once and fetches again next time", async () => {
    lifetimeFails = true;
    const first = await getGuestProfile("octocat");
    expect(first?.lifetime.commits).toBe(10);
    expect(first?.partial).toBe(true);

    lifetimeFails = false;
    const second = await getGuestProfile("octocat");
    expect(second?.lifetime.commits).toBe(1000);
    expect(second?.partial).toBeUndefined();
  });

  it("caches a complete profile", async () => {
    lifetimeFails = false;
    await getGuestProfile("octocat");
    const calls = vi.mocked(githubRequest).mock.calls.length;
    await getGuestProfile("octocat");
    expect(vi.mocked(githubRequest).mock.calls.length).toBe(calls);
  });
});
