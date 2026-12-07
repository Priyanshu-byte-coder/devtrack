import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { GET } from "@/app/api/metrics/languages/route";
import { NextRequest } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { resolveAppUser } from "@/lib/resolve-user";
import { getAccountToken, getAllAccounts } from "@/lib/github-accounts";

// Mock next-auth
vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(),
}));

// Mock resolve-user
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn(),
}));

// Mock github-accounts
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
}));

// Mock Supabase
const mockEq = vi.fn();
const mockSelect = vi.fn();
const mockFrom = vi.fn().mockImplementation((table: string) => {
  return {
    select: mockSelect,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: (table: string) => mockFrom(table),
  },
}));

// Mock metrics cache
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: vi.fn(() => false),
  metricsCacheKey: vi.fn((userId: string, endpoint: string, params: any) => {
    const paramStr = params
      ? Object.entries(params)
          .sort()
          .map(([k, v]) => `${k}=${v}`)
          .join("&")
      : "";
    return `metrics:${userId}:${endpoint}${paramStr ? ":" + paramStr : ""}`;
  }),
  withMetricsCache: vi.fn(async (_config, callback) => callback()),
  METRICS_CACHE_TTL_SECONDS: {
    languages: 3600,
  },
}));

// Global fetch mock
const originalFetch = global.fetch;
let fetchMock: any;

describe("Language Metrics Endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock = vi.fn();
    global.fetch = fetchMock;

    // Default successful session
    (getServerSession as any).mockResolvedValue({
      accessToken: "test-token",
      githubLogin: "test-user",
      githubId: "user-123",
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("returns 401 when no session", async () => {
    (getServerSession as any).mockResolvedValue(null);
    const req = new NextRequest("http://localhost/api/metrics/languages");

    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(401);
    expect(data.error).toBe("Unauthorized");
  });

  it("returns 401 when no accessToken", async () => {
    (getServerSession as any).mockResolvedValue({
      githubLogin: "test-user",
    });
    const req = new NextRequest("http://localhost/api/metrics/languages");

    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(401);
    expect(data.error).toBe("Unauthorized");
  });

  it("returns complete language data when all repositories succeed", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          total_count: 1,
          items: [
            {
              repository: {
                full_name: "user/repo1",
              },
              commit: { author: { date: new Date().toISOString() } },
            },
            {
              repository: {
                full_name: "user/repo2",
              },
              commit: { author: { date: new Date().toISOString() } },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          TypeScript: 50000,
          JavaScript: 30000,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          Python: 40000,
          TypeScript: 20000,
        }),
      });

    const req = new NextRequest("http://localhost/api/metrics/languages");
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.isComplete).toBe(true);
    expect(data.failedRepositoriesCount).toBe(0);
    expect(data.languages).toBeDefined();
    expect(Array.isArray(data.languages)).toBe(true);
    expect(data.languages.length).toBeGreaterThan(0);
  });

  it("tracks failed repository with 403 status", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          total_count: 1,
          items: [
            {
              repository: {
                full_name: "user/repo1",
              },
              commit: { author: { date: new Date().toISOString() } },
            },
            {
              repository: {
                full_name: "user/repo2",
              },
              commit: { author: { date: new Date().toISOString() } },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          TypeScript: 50000,
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
      });

    const req = new NextRequest("http://localhost/api/metrics/languages");
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.isComplete).toBe(false);
    expect(data.failedRepositoriesCount).toBe(1);
    expect(data.languages).toBeDefined();
  });

  it("tracks failed repository with 404 status", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          total_count: 1,
          items: [
            {
              repository: {
                full_name: "user/repo1",
              },
              commit: { author: { date: new Date().toISOString() } },
            },
            {
              repository: {
                full_name: "user/repo-deleted",
              },
              commit: { author: { date: new Date().toISOString() } },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          TypeScript: 50000,
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

    const req = new NextRequest("http://localhost/api/metrics/languages");
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.isComplete).toBe(false);
    expect(data.failedRepositoriesCount).toBe(1);
  });

  it("tracks multiple failed repositories", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          total_count: 1,
          items: [
            {
              repository: { full_name: "user/repo1" },
              commit: { author: { date: new Date().toISOString() } },
            },
            {
              repository: { full_name: "user/repo2" },
              commit: { author: { date: new Date().toISOString() } },
            },
            {
              repository: { full_name: "user/repo3" },
              commit: { author: { date: new Date().toISOString() } },
            },
            {
              repository: { full_name: "user/repo4" },
              commit: { author: { date: new Date().toISOString() } },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ TypeScript: 50000 }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ Python: 30000 }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
      });

    const req = new NextRequest("http://localhost/api/metrics/languages");
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.isComplete).toBe(false);
    expect(data.failedRepositoriesCount).toBe(2);
    expect(data.languages).toBeDefined();
  });

  it("handles fetch exception for repository language request", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          total_count: 1,
          items: [
            {
              repository: { full_name: "user/repo1" },
              commit: { author: { date: new Date().toISOString() } },
            },
            {
              repository: { full_name: "user/repo2" },
              commit: { author: { date: new Date().toISOString() } },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ TypeScript: 50000 }),
      })
      .mockRejectedValueOnce(new Error("Network timeout"));

    const req = new NextRequest("http://localhost/api/metrics/languages");
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.isComplete).toBe(false);
    expect(data.failedRepositoriesCount).toBe(1);
  });

  it("returns 502 when search API fails", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
    });

    const req = new NextRequest("http://localhost/api/metrics/languages");
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(502);
    expect(data.error).toBe("GitHub API error");
    expect(data.isComplete).toBe(false);
  });

  it("includes failed repositories in development mode", async () => {
    const originalEnv = process.env.NODE_ENV;
    (process.env as Record<string, string>).NODE_ENV = "development";

    // The two repositories' languages are fetched in parallel, so answer by
    // URL rather than call order: which request lands first isn't fixed.
    fetchMock.mockImplementation(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/search/commits"))
        return {
          ok: true,
          json: async () => ({
            total_count: 1,
            items: [
              {
                repository: { full_name: "user/repo1" },
                commit: { author: { date: new Date().toISOString() } },
              },
              {
                repository: { full_name: "user/repo-broken" },
                commit: { author: { date: new Date().toISOString() } },
              },
            ],
          }),
        };
      if (url.includes("/repos/user/repo-broken/"))
        return { ok: false, status: 403 };
      return { ok: true, json: async () => ({ TypeScript: 50000 }) };
    });

    const req = new NextRequest("http://localhost/api/metrics/languages");
    const res = await GET(req);
    const data = await res.json();

    expect(data.failedRepositories).toBeDefined();
    expect(Array.isArray(data.failedRepositories)).toBe(true);
    expect(data.failedRepositories.length).toBe(1);
    expect(data.failedRepositories[0]).toHaveProperty(
      "name",
      "user/repo-broken"
    );
    expect(data.failedRepositories[0]).toHaveProperty("statusCode", 403);
    expect(data.failedRepositories[0]).toHaveProperty("error");

    (process.env as Record<string, string>).NODE_ENV = originalEnv ?? "";
  });

  it("does not include failed repositories in production mode", async () => {
    const originalEnv = process.env.NODE_ENV;
    (process.env as Record<string, string>).NODE_ENV = "production";

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          total_count: 1,
          items: [
            {
              repository: { full_name: "user/repo1" },
              commit: { author: { date: new Date().toISOString() } },
            },
            {
              repository: { full_name: "user/repo-broken" },
              commit: { author: { date: new Date().toISOString() } },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ TypeScript: 50000 }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
      });

    const req = new NextRequest("http://localhost/api/metrics/languages");
    const res = await GET(req);
    const data = await res.json();

    expect(data.failedRepositories).toBeUndefined();
    expect(data.failedRepositoriesCount).toBe(1);

    (process.env as Record<string, string>).NODE_ENV = originalEnv ?? "";
  });

  it("handles linked account request", async () => {
    (resolveAppUser as any).mockResolvedValue({ id: "app-user-123" });
    (getAccountToken as any).mockResolvedValue("linked-token");
    mockSelect.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: { github_login: "linked-user" },
            error: null,
          }),
        }),
      }),
    });

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          total_count: 1,
          items: [
            {
              repository: { full_name: "linked-user/repo1" },
              commit: { author: { date: new Date().toISOString() } },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ TypeScript: 50000 }),
      });

    const req = new NextRequest(
      "http://localhost/api/metrics/languages?accountId=linked-user-456"
    );
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.isComplete).toBe(true);
  });

  it("returns 404 when linked account not found", async () => {
    (resolveAppUser as any).mockResolvedValue({ id: "app-user-123" });
    (getAccountToken as any).mockResolvedValue(null);

    const req = new NextRequest(
      "http://localhost/api/metrics/languages?accountId=non-existent"
    );
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(404);
    expect(data.error).toBe("Account not found");
  });
  describe("weighting by the user's commits", () => {
    const commit = (repo: string) => ({
      repository: { full_name: repo },
      commit: { author: { date: new Date().toISOString() } },
    });
    const respond = (
      items: ReturnType<typeof commit>[],
      languages: Record<string, Record<string, number>>
    ) =>
      fetchMock.mockImplementation(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.includes("/search/commits"))
          return {
            ok: true,
            json: async () => ({ total_count: items.length, items }),
          };
        const repo = Object.keys(languages).find((name) =>
          url.includes(`/repos/${name}/languages`)
        );
        return { ok: true, json: async () => (repo ? languages[repo] : {}) };
      });

    it("ranks languages by commits, not by repository size", async () => {
      // One commit to this 4.7 MB TypeScript repository and three to a 20 KB
      // Python one. Summing bytes put TypeScript first at 92.6%.
      respond(
        [
          commit("Priyanshu-byte-coder/devtrack"),
          commit("alice/budget-bot"),
          commit("alice/budget-bot"),
          commit("alice/budget-bot"),
        ],
        {
          "Priyanshu-byte-coder/devtrack": {
            TypeScript: 4_705_089,
            JavaScript: 197_391,
            PLpgSQL: 96_616,
            CSS: 59_845,
            Dockerfile: 2_926,
            Python: 2_840,
            HTML: 2_340,
            Shell: 73,
          },
          "alice/budget-bot": { Python: 20_000 },
        }
      );

      const res = await GET(
        new NextRequest("http://localhost/api/metrics/languages")
      );
      const data = await res.json();

      expect(data.languages.slice(0, 3)).toEqual([
        { name: "Python", bytes: 22_840, percentage: 75 },
        { name: "TypeScript", bytes: 4_705_089, percentage: 23.2 },
        { name: "JavaScript", bytes: 197_391, percentage: 1 },
      ]);
    });

    it("reads the 20 repositories with the most commits", async () => {
      // Search returns newest first. The repository with most commits was
      // last touched before 20 others and used to be left out.
      const recent = Array.from({ length: 20 }, (_, i) =>
        commit(`alice/recent-${i}`)
      );
      const main = Array.from({ length: 30 }, () =>
        commit("alice/main-project")
      );
      respond([...recent, ...main], {
        "alice/main-project": { Rust: 5_000 },
        ...Object.fromEntries(
          Array.from({ length: 20 }, (_, i) => [
            `alice/recent-${i}`,
            { Go: 1_000 },
          ])
        ),
      });

      const res = await GET(
        new NextRequest("http://localhost/api/metrics/languages")
      );
      const data = await res.json();

      const requested = fetchMock.mock.calls
        .map(([input]) => String(input))
        .filter((url) => url.includes("/languages"));
      expect(requested).toHaveLength(20);
      expect(requested.some((url) => url.includes("alice/main-project"))).toBe(
        true
      );
      expect(data.languages[0]).toMatchObject({ name: "Rust" });
    });
  });

  it("adds up commit shares across accounts for accountId=combined", async () => {
    (resolveAppUser as any).mockResolvedValue({ id: "app-user-123" });
    (getAllAccounts as any).mockResolvedValue([
      { githubId: "user-123", githubLogin: "test-user", token: "test-token" },
      { githubId: "user-456", githubLogin: "work-user", token: "work-token" },
    ]);

    fetchMock.mockImplementation(async (input: string | URL | Request) => {
      const url = decodeURIComponent(
        String(input instanceof Request ? input.url : input)
      );
      if (url.includes("/search/commits") && url.includes("author:test-user")) {
        return {
          ok: true,
          json: async () => ({
            total_count: 1,
            items: [
              {
                repository: { full_name: "test-user/app" },
                commit: { author: { date: new Date().toISOString() } },
              },
            ],
          }),
        };
      }
      if (url.includes("/search/commits") && url.includes("author:work-user")) {
        return {
          ok: true,
          json: async () => ({
            total_count: 1,
            items: [
              {
                repository: { full_name: "acme/service" },
                commit: { author: { date: new Date().toISOString() } },
              },
            ],
          }),
        };
      }
      if (url.includes("/repos/test-user/app/languages")) {
        return { ok: true, json: async () => ({ TypeScript: 3000 }) };
      }
      if (url.includes("/repos/acme/service/languages")) {
        return {
          ok: true,
          json: async () => ({ TypeScript: 1000, Go: 6000 }),
        };
      }
      return { ok: false, status: 404 };
    });

    const req = new NextRequest(
      "http://localhost/api/metrics/languages?accountId=combined"
    );
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.isComplete).toBe(true);
    // One commit to each repository: the TypeScript one counts fully, the
    // other splits 1,000 : 6,000 between TypeScript and Go.
    expect(data.languages).toEqual([
      { name: "TypeScript", bytes: 4000, percentage: 57.1 },
      { name: "Go", bytes: 6000, percentage: 42.9 },
    ]);
  });

  it("marks response incomplete when more than 20 repositories are present", async () => {
    const items = Array.from({ length: 25 }, (_, i) => ({
      repository: { full_name: `user/repo-${i + 1}` },
      commit: { author: { date: new Date().toISOString() } },
    }));

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        total_count: 25,
        items,
      }),
    });

    for (let i = 0; i < 20; i++) {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ TypeScript: 1000 }),
      });
    }

    const req = new NextRequest("http://localhost/api/metrics/languages");
    const res = await GET(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.isComplete).toBe(false);
    expect(data.omittedRepositoriesCount).toBe(5);
    expect(data.failedRepositoriesCount).toBe(0);
    expect(data.partialReason).toContain("20");
    expect(data.partialReason).toContain("5");
    expect(fetchMock).toHaveBeenCalledTimes(21);
  });
});
