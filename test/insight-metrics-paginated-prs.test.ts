// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

// The real PR route runs; only GitHub and the other three metrics are stubbed.
const mocks = vi.hoisted(() => ({
  githubRequest: vi.fn(),
  contributions: vi.fn(),
  streak: vi.fn(),
  repos: vi.fn(),
}));

vi.mock("@/app/api/metrics/contributions/route", () => ({
  GET: mocks.contributions,
}));
vi.mock("@/app/api/metrics/streak/route", () => ({ GET: mocks.streak }));
vi.mock("@/app/api/metrics/repos/route", () => ({ GET: mocks.repos }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: async () => ({
    accessToken: "test-token",
    githubLogin: "alice",
  }),
}));
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
}));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: {} }));
vi.mock("@/lib/supabase-admin", () => ({ isSupabaseAdminAvailable: false }));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: () => false,
  METRICS_CACHE_TTL_SECONDS: { prs: 900 },
  metricsCacheKey: () => "key",
  withMetricsCache: (_options: unknown, load: () => unknown) => load(),
}));

import { loadInsightMetrics } from "@/lib/insight-metrics";

const merged = (number: number) => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/acme/project/pull/${number}`,
  state: "MERGED",
  isDraft: false,
  createdAt: "2026-12-01T00:00:00Z",
  mergedAt: "2026-12-01T03:00:00Z",
  closedAt: "2026-12-01T03:00:00Z",
  additions: 10,
  deletions: 2,
  repository: { nameWithOwner: "acme/project" },
  reviews: { nodes: [] },
  decisions: { nodes: [] },
  draftEvents: { nodes: [] },
});
const prRange = (start: number, count: number) =>
  Array.from({ length: count }, (_, i) => merged(start + i));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.githubRequest.mockReset();
  mocks.contributions.mockResolvedValue(Response.json({ data: {}, total: 0 }));
  mocks.streak.mockResolvedValue(Response.json({ current: 0, longest: 0 }));
  mocks.repos.mockResolvedValue(Response.json({ repos: [] }));
});

const request = () =>
  new Request("https://devtrack.example/api/ai-insights", {
    headers: { cookie: "next-auth.session-token=dummy" },
  });

it("loads insights for a month with more than one search page of merges", async () => {
  mocks.githubRequest
    .mockResolvedValueOnce(
      Response.json({
        data: {
          inRange: {
            issueCount: 114,
            pageInfo: { hasNextPage: true, endCursor: "c1" },
            nodes: prRange(1, 100),
          },
          openNow: { issueCount: 2, nodes: [] },
          openDrafts: { issueCount: 0 },
          user: null,
        },
      })
    )
    .mockResolvedValueOnce(
      Response.json({
        data: {
          inRange: {
            issueCount: 114,
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: prRange(101, 14),
          },
        },
      })
    );

  const [, prs] = await loadInsightMetrics(request());

  expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
  expect(prs).toMatchObject({
    open: 2,
    merged: 114,
    avgReviewHours: 3,
    summary: { mergedExternal: 114, sampled: false },
  });
});

it("still refuses insights from a merge list cut short", async () => {
  mocks.githubRequest
    .mockResolvedValueOnce(
      Response.json({
        data: {
          inRange: {
            issueCount: 114,
            pageInfo: { hasNextPage: true, endCursor: "c1" },
            nodes: prRange(1, 100),
          },
          openNow: { issueCount: 0, nodes: [] },
          openDrafts: { issueCount: 0 },
          user: null,
        },
      })
    )
    .mockRejectedValueOnce(new Error("GitHub timeout"));

  await expect(loadInsightMetrics(request())).rejects.toMatchObject({
    response: { status: 503 },
  });
});
