import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPublicProfile } from "@/lib/public-profile-data";

const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
}));

// Every query builder call returns the builder; awaiting it gives no rows.
function emptyQuery(): unknown {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit", "single"]) q[m] = () => q;
  q.then = (resolve: (v: unknown) => void) =>
    resolve({ data: [], error: null });
  return q;
}

vi.mock("@/lib/supabase", () => ({
  getUserByUsername: vi.fn().mockResolvedValue({
    id: "user-1",
    github_login: "gone-user",
    timezone: "UTC",
    pinned_repos: [],
  }),
  supabaseAdmin: { from: () => emptyQuery() },
}));
vi.mock("@/lib/github-app", () => ({
  resolveServerGitHubToken: vi.fn().mockResolvedValue("token"),
}));
vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/github-achievements", () => ({
  syncGitHubAchievementsForUser: vi
    .fn()
    .mockResolvedValue({ achievements: [], syncedAt: null, error: null }),
}));
vi.mock("@/lib/pinned-repos", () => ({
  fetchPinnedRepoDetails: vi.fn().mockResolvedValue([]),
}));

function graphqlResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body };
}

describe("fetchPublicProfile for a member whose GitHub account is gone", () => {
  beforeEach(() => {
    mocks.githubRequest.mockReset();
    // Gists go through REST; any other URL is the GraphQL stats request.
    mocks.githubRequest.mockImplementation((url: string) =>
      url.includes("/gists")
        ? Promise.resolve({ ok: true, status: 200, json: async () => [] })
        : Promise.resolve(
            graphqlResponse({
              data: { user: null },
              errors: [
                {
                  type: "NOT_FOUND",
                  message:
                    "Could not resolve to a User with the login of 'gone-user'.",
                },
              ],
            })
          )
    );
  });

  it("returns null so the page 404s instead of erroring", async () => {
    await expect(
      fetchPublicProfile("gone-user", { includeAchievements: true })
    ).resolves.toBeNull();
  });

  it("still throws when GitHub fails for another reason", async () => {
    mocks.githubRequest.mockImplementation((url: string) =>
      url.includes("/gists")
        ? Promise.resolve({ ok: true, status: 200, json: async () => [] })
        : Promise.resolve(
            graphqlResponse({
              data: { user: null },
              errors: [
                { type: "RATE_LIMITED", message: "API rate limit exceeded" },
              ],
            })
          )
    );
    await expect(fetchPublicProfile("gone-user")).rejects.toThrow(
      /Public profile stats unavailable/
    );
  });
});

describe("fetchPublicProfile authenticated public pull request count", () => {
  it.each([17, 42])(
    "uses the GraphQL public-only count (%i) without a REST search",
    async (issueCount) => {
      mocks.githubRequest.mockReset();
      mocks.githubRequest.mockImplementation(async (url: string) => {
        if (url === "https://api.github.com/users/gone-user") {
          return graphqlResponse({ public_gists: 3 });
        }
        if (url !== "https://api.github.com/graphql") {
          throw new Error(`Unexpected GitHub request: ${url}`);
        }
        return graphqlResponse({
          data: {
            publicPrs: { issueCount },
            user: {
              pullRequests: { totalCount: 999 },
              repositories: { nodes: [] },
              year: { contributionCalendar: { weeks: [] } },
              recent: { commitContributionsByRepository: [] },
            },
          },
        });
      });

      await expect(fetchPublicProfile("gone-user")).resolves.toMatchObject({
        pullRequests: issueCount,
        publicGists: 3,
      });
      const graphqlCalls = mocks.githubRequest.mock.calls.filter(
        ([url, request]) =>
          url === "https://api.github.com/graphql" &&
          String(request.body).includes("query ProfileStats")
      );
      expect(graphqlCalls).toHaveLength(1);
      // Besides the stats query: gists, and the streak's contribution days
      // (GraphQL, cached across these cases). No REST search.
      expect(
        new Set(mocks.githubRequest.mock.calls.map(([url]) => url))
      ).toEqual(
        new Set([
          "https://api.github.com/graphql",
          "https://api.github.com/users/gone-user",
        ])
      );
      const [, request] = graphqlCalls[0];
      expect(request.headers.Authorization).toBe("Bearer token");
      const { query, variables } = JSON.parse(request.body);
      expect(query).toMatch(
        /publicPrs:\s*search\(query: \$prQuery, type: ISSUE, first: 0\)\s*\{\s*issueCount\s*\}/
      );
      expect(variables).toMatchObject({
        login: "gone-user",
        prQuery: "type:pr author:gone-user is:public",
      });
    }
  );
});
