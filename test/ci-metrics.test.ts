import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchCIAnalyticsForAccount,
  mergeCIAnalytics,
  CIAnalyticsResponse,
} from "../src/lib/ci-analytics";
import { GitHubAuthError } from "@/lib/github-fetch";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

// Mock the route's dependencies to prevent resolution failures during import
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: {} as any }));
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
  mergeMetrics: vi.fn(),
}));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: vi.fn() }));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: vi.fn(),
  metricsCacheKey: vi.fn(),
  withMetricsCache: vi.fn(),
}));
vi.mock("@/lib/server-session", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));

describe("CI Metrics Route Helpers", () => {
  let consoleErrorSpy: any;

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    consoleErrorSpy.mockRestore();
  });

  describe("fetchCIAnalyticsForAccount", () => {
    it("should compile CI analytics when all repo requests succeed", async () => {
      const mockFetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes("/search/commits")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              items: [
                {
                  repository: { full_name: "user/repo-a" },
                  commit: { author: { date: new Date().toISOString() } },
                },
                {
                  repository: { full_name: "user/repo-b" },
                  commit: { author: { date: new Date().toISOString() } },
                },
              ],
              total_count: 2,
            }),
          });
        }
        if (
          url.includes("/repos/user/repo-a/actions/runs") ||
          url.includes("/repos/user/repo-b/actions/runs")
        ) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              workflow_runs: [
                {
                  conclusion: "success",
                  created_at: "2026-05-20T10:00:00Z",
                  run_started_at: "2026-05-20T10:01:00Z",
                  name: "CI Workflow",
                  updated_at: "2026-05-20T10:05:00Z",
                },
              ],
            }),
          });
        }
        return Promise.resolve({ ok: false, status: 404 });
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchCIAnalyticsForAccount("fake-token", "user");
      expect(result.successRate).toBe(100);
      expect(result.averageDurationMinutes).toBe(4);
      expect(result.totalRuns).toBe(2);
      expect(result.reposChecked).toBe(2);
      expect(result.failedRepos).toEqual([]);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });

    it("retains the valid duration sample count and total for account merges", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation(async (url: string) => ({
          ok: true,
          json: async () =>
            url.includes("/search/commits")
              ? {
                  items: [
                    {
                      repository: { full_name: "user/repo-a" },
                      commit: { author: { date: new Date().toISOString() } },
                    },
                  ],
                  total_count: 1,
                }
              : {
                  workflow_runs: [
                    {
                      conclusion: "success",
                      name: "CI",
                      run_started_at: "2026-05-20T10:00:00Z",
                      updated_at: "2026-05-20T10:10:00Z",
                    },
                    {
                      conclusion: "startup_failure",
                      name: "CI",
                      run_started_at: null,
                      updated_at: "2026-05-20T10:10:00Z",
                    },
                  ],
                },
        }))
      );
      const result = await fetchCIAnalyticsForAccount("fake-token", "user");
      expect(result.totalRuns).toBe(2);
      expect(result.durationSampleCount).toBe(1);
      expect(result.durationTotalMinutes).toBe(10);
      expect(result.averageDurationMinutes).toBe(10);
    });

    it("aggregates runs across pages but caps requests at three per repo", async () => {
      const requestUrls: string[] = [];
      const mockFetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes("/search/commits")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              items: [
                {
                  repository: { full_name: "user/repo-a" },
                  commit: { author: { date: new Date().toISOString() } },
                },
              ],
              total_count: 1,
            }),
          });
        }
        requestUrls.push(url);
        const page = Number(new URL(url).searchParams.get("page") ?? "1");
        return Promise.resolve({
          ok: true,
          headers: {
            get: (name: string) =>
              name === "Link" && page < 4
                ? `<https://api.github.com/repos/user/repo-a/actions/runs?per_page=100&page=${page + 1}>; rel="next", <https://api.github.com/repos/user/repo-a/actions/runs?per_page=100&page=4>; rel="last"`
                : null,
          },
          json: async () => ({
            workflow_runs: [
              {
                conclusion: page === 1 ? "success" : "failure",
                created_at: "2026-05-20T10:00:00Z",
                name: "CI",
                updated_at: "2026-05-20T10:05:00Z",
              },
            ],
          }),
        });
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchCIAnalyticsForAccount("fake-token", "user");

      expect(requestUrls).toHaveLength(3);
      expect(requestUrls[1]).toContain("page=2");
      expect(requestUrls[2]).toContain("page=3");
      expect(result.totalRuns).toBe(3);
      expect(result.successRate).toBe(33);
    });

    it("should only count runs that reached a pass or fail result", async () => {
      const run = (conclusion: string, name: string, minutes: number) => ({
        conclusion,
        name,
        created_at: "2026-05-20T10:00:00Z",
        run_started_at: "2026-05-20T10:00:00Z",
        updated_at: `2026-05-20T10:0${minutes}:00Z`,
      });
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation((url: string) =>
          Promise.resolve({
            ok: true,
            json: async () =>
              url.includes("/search/commits")
                ? {
                    items: [
                      {
                        repository: { full_name: "user/repo-a" },
                        commit: { author: { date: new Date().toISOString() } },
                      },
                    ],
                    total_count: 1,
                  }
                : {
                    workflow_runs: [
                      run("success", "Build", 4),
                      run("failure", "Build", 4),
                      run("timed_out", "E2E", 6),
                      run("startup_failure", "E2E", 2),
                      run("skipped", "Deploy", 0),
                      run("cancelled", "Deploy", 1),
                      run("neutral", "Deploy", 1),
                      run("action_required", "Deploy", 0),
                      run("stale", "Deploy", 0),
                    ],
                  },
          })
        )
      );

      const result = await fetchCIAnalyticsForAccount("fake-token", "user");

      expect(result.totalRuns).toBe(4);
      expect(result.successRate).toBe(25);
      expect(result.averageDurationMinutes).toBe(4);
      expect(result.flakiestWorkflow).toBe("E2E");
    });

    it("should handle partial failures gracefully when some repo fetches throw an error", async () => {
      const mockFetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes("/search/commits")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              items: [
                {
                  repository: { full_name: "user/repo-a" },
                  commit: { author: { date: new Date().toISOString() } },
                },
                {
                  repository: { full_name: "user/repo-b" },
                  commit: { author: { date: new Date().toISOString() } },
                },
              ],
              total_count: 2,
            }),
          });
        }
        if (url.includes("/repos/user/repo-a/actions/runs")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              workflow_runs: [
                {
                  conclusion: "success",
                  created_at: "2026-05-20T10:00:00Z",
                  run_started_at: "2026-05-20T10:00:00Z",
                  name: "CI Workflow",
                  updated_at: "2026-05-20T10:05:00Z",
                },
              ],
            }),
          });
        }
        if (url.includes("/repos/user/repo-b/actions/runs")) {
          return Promise.reject(new Error("GitHub API Connection timeout"));
        }
        return Promise.resolve({ ok: false, status: 404 });
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchCIAnalyticsForAccount("fake-token", "user");

      // Should aggregate only the successful one (repo-a)
      expect(result.successRate).toBe(100);
      expect(result.averageDurationMinutes).toBe(5);
      expect(result.totalRuns).toBe(1);
      expect(result.reposChecked).toBe(2);
      // Should log the error
      expect(consoleErrorSpy).toHaveBeenCalled();
      expect(consoleErrorSpy.mock.calls[0][0]).toContain(
        "Failed to fetch signals for repo user/repo-b:"
      );
      // Should track the failed repository in the failedRepos metadata field
      expect(result.failedRepos).toEqual(["user/repo-b"]);
    });

    it("should handle non-ok responses that trigger throw (like 500) gracefully", async () => {
      const mockFetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes("/search/commits")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              items: [
                {
                  repository: { full_name: "user/repo-a" },
                  commit: { author: { date: new Date().toISOString() } },
                },
              ],
              total_count: 2,
            }),
          });
        }
        if (url.includes("/repos/user/repo-a/actions/runs")) {
          return Promise.resolve({
            ok: false,
            status: 500,
            statusText: "Internal Server Error",
          });
        }
        return Promise.resolve({ ok: false, status: 404 });
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchCIAnalyticsForAccount("fake-token", "user");

      expect(result.successRate).toBe(0);
      expect(result.totalRuns).toBe(0);
      expect(result.reposChecked).toBe(1);
      expect(consoleErrorSpy).toHaveBeenCalled();
      expect(result.failedRepos).toEqual(["user/repo-a"]);
    });

    it("should ignore 404 and 403 status codes without recording them as failedRepos", async () => {
      const mockFetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes("/search/commits")) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              items: [
                {
                  repository: { full_name: "user/repo-a" },
                  commit: { author: { date: new Date().toISOString() } },
                },
                {
                  repository: { full_name: "user/repo-b" },
                  commit: { author: { date: new Date().toISOString() } },
                },
              ],
              total_count: 2,
            }),
          });
        }
        if (url.includes("/repos/user/repo-a/actions/runs")) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              workflow_runs: [
                {
                  conclusion: "success",
                  created_at: "2026-05-20T10:00:00Z",
                  name: "CI Workflow",
                  updated_at: "2026-05-20T10:05:00Z",
                },
              ],
            }),
          });
        }
        if (url.includes("/repos/user/repo-b/actions/runs")) {
          return Promise.resolve({
            ok: false,
            status: 404,
          });
        }
        return Promise.resolve({ ok: false, status: 404 });
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchCIAnalyticsForAccount("fake-token", "user");

      expect(result.successRate).toBe(100);
      expect(result.totalRuns).toBe(1);
      expect(result.reposChecked).toBe(2);
      expect(result.failedRepos).toEqual([]);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });

    it("rethrows GitHubRateLimitError instead of swallowing it into failedRepos", async () => {
      const rateLimitErr = new GitHubRateLimitError(
        {
          code: "GITHUB_RATE_LIMITED",
          message: "Rate limit exceeded",
          resetAt: null,
          resetAtEpoch: null,
        },
        45
      );
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation((url: string) => {
          if (url.includes("/search/commits")) {
            return Promise.resolve({
              ok: true,
              json: async () => ({
                items: [
                  {
                    repository: { full_name: "user/repo-a" },
                    commit: { author: { date: new Date().toISOString() } },
                  },
                ],
                total_count: 1,
              }),
            });
          }
          if (url.includes("/repos/user/repo-a/actions/runs")) {
            return Promise.reject(rateLimitErr);
          }
          return Promise.resolve({ ok: false, status: 404 });
        })
      );

      await expect(
        fetchCIAnalyticsForAccount("fake-token-rl-1", "user")
      ).rejects.toThrow(GitHubRateLimitError);
    });

    it("rethrows GitHubRateLimitError when /actions/runs returns HTTP 429", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation((url: string) => {
          if (url.includes("/search/commits")) {
            return Promise.resolve({
              ok: true,
              json: async () => ({
                items: [
                  {
                    repository: { full_name: "user/repo-a" },
                    commit: { author: { date: new Date().toISOString() } },
                  },
                ],
                total_count: 1,
              }),
            });
          }
          if (url.includes("/repos/user/repo-a/actions/runs")) {
            return Promise.resolve(
              new Response(JSON.stringify({ message: "rate limited" }), {
                status: 429,
                headers: { "retry-after": "90" },
              })
            );
          }
          return Promise.resolve({ ok: false, status: 404 });
        })
      );

      await expect(
        fetchCIAnalyticsForAccount("fake-token-rl-2", "user")
      ).rejects.toThrow(GitHubRateLimitError);
    });

    it("rethrows GitHubAuthError on 401 or thrown auth failure instead of swallowing it into failedRepos", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation((url: string) => {
          if (url.includes("/search/commits")) {
            return Promise.resolve({
              ok: true,
              json: async () => ({
                items: [
                  {
                    repository: { full_name: "user/repo-a" },
                    commit: { author: { date: new Date().toISOString() } },
                  },
                ],
                total_count: 1,
              }),
            });
          }
          if (url.includes("/repos/user/repo-a/actions/runs")) {
            return Promise.resolve({
              ok: false,
              status: 401,
              headers: new Headers(),
            });
          }
          return Promise.resolve({ ok: false, status: 404 });
        })
      );

      await expect(
        fetchCIAnalyticsForAccount("fake-token-auth-1", "user")
      ).rejects.toThrow(GitHubAuthError);
    });

    it("produces identical durationTotalMinutes and averageDurationMinutes across [2s, 21s, 22s] permutations", async () => {
      const makeRun = (seconds: number) => {
        const startedAt = Date.parse("2026-05-20T10:00:00Z");
        return {
          conclusion: "success",
          name: "CI",
          run_started_at: new Date(startedAt).toISOString(),
          updated_at: new Date(startedAt + seconds * 1000).toISOString(),
        };
      };

      const permutations = [
        [2, 21, 22],
        [2, 22, 21],
        [21, 2, 22],
        [21, 22, 2],
        [22, 2, 21],
        [22, 21, 2],
      ];

      for (const order of permutations) {
        vi.stubGlobal(
          "fetch",
          vi.fn().mockImplementation(async (url: string) => ({
            ok: true,
            json: async () =>
              url.includes("/search/commits")
                ? {
                    items: [
                      {
                        repository: { full_name: "user/repo-a" },
                        commit: { author: { date: new Date().toISOString() } },
                      },
                    ],
                    total_count: 1,
                  }
                : {
                    workflow_runs: order.map(makeRun),
                  },
          }))
        );

        const result = await fetchCIAnalyticsForAccount("fake-token", "user");
        expect(result.durationSampleCount).toBe(3);
        expect(result.durationTotalMinutes).toBe(0.75);
        expect(result.averageDurationMinutes).toBe(0.3);
      }
    });

    it("produces identical averages across permutations of mixed-magnitude durations", async () => {
      const makeRun = (ms: number) => {
        const startedAt = Date.parse("2026-05-20T10:00:00Z");
        return {
          conclusion: "success",
          name: "CI",
          run_started_at: new Date(startedAt).toISOString(),
          updated_at: new Date(startedAt + ms).toISOString(),
        };
      };

      const permutations = [
        [1000, 600000, 12000, 3000, 150000],
        [600000, 150000, 12000, 3000, 1000],
        [12000, 1000, 150000, 600000, 3000],
      ];

      const results: CIAnalyticsResponse[] = [];
      for (const order of permutations) {
        vi.stubGlobal(
          "fetch",
          vi.fn().mockImplementation(async (url: string) => ({
            ok: true,
            json: async () =>
              url.includes("/search/commits")
                ? {
                    items: [
                      {
                        repository: { full_name: "user/repo-a" },
                        commit: { author: { date: new Date().toISOString() } },
                      },
                    ],
                    total_count: 1,
                  }
                : {
                    workflow_runs: order.map(makeRun),
                  },
          }))
        );

        results.push(await fetchCIAnalyticsForAccount("fake-token", "user"));
      }

      for (const result of results) {
        expect(result.durationSampleCount).toBe(5);
        expect(result.durationTotalMinutes).toBe(766000 / 60000);
        expect(result.averageDurationMinutes).toBe(2.6);
        expect(result.durationTotalMinutes).toBe(
          results[0].durationTotalMinutes
        );
        expect(result.averageDurationMinutes).toBe(
          results[0].averageDurationMinutes
        );
      }
    });
  });

  describe("mergeCIAnalytics", () => {
    it("should merge two CI analytics objects correctly including failedRepos", () => {
      const a: CIAnalyticsResponse = {
        successRate: 80,
        averageDurationMinutes: 10,
        flakiestWorkflow: "workflow-a",
        totalRuns: 10,
        reposChecked: 3,
        failedRepos: ["user/repo-c"],
      };

      const b: CIAnalyticsResponse = {
        successRate: 90,
        averageDurationMinutes: 8,
        flakiestWorkflow: "workflow-b",
        totalRuns: 20,
        reposChecked: 2,
        failedRepos: ["user/repo-d", "user/repo-e"],
      };

      const merged = mergeCIAnalytics(a, b);

      expect(merged.successRate).toBe(87);
      expect(merged.averageDurationMinutes).toBe(8.7);
      expect(merged.flakiestWorkflow).toBe("workflow-a");
      expect(merged.totalRuns).toBe(30);
      expect(merged.reposChecked).toBe(5);
      expect(merged.failedRepos).toEqual([
        "user/repo-c",
        "user/repo-d",
        "user/repo-e",
      ]);
    });

    it("should handle missing failedRepos fields", () => {
      const a: CIAnalyticsResponse = {
        successRate: 100,
        averageDurationMinutes: 5,
        flakiestWorkflow: null,
        totalRuns: 5,
        reposChecked: 1,
      };

      const b: CIAnalyticsResponse = {
        successRate: 100,
        averageDurationMinutes: 5,
        flakiestWorkflow: null,
        totalRuns: 5,
        reposChecked: 1,
      };

      const merged = mergeCIAnalytics(a, b);
      expect(merged.failedRepos).toEqual([]);
    });
  });
});
