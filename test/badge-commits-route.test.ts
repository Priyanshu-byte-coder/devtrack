import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/badge/commits/route";
import { renderCommitsBadge } from "@/lib/gamification/stat-badge";
import { githubRequest } from "@/lib/github-request";

vi.mock("@/lib/badge-rate-limit", () => ({
  getBadgeClientIp: () => "test-client",
  checkBadgeRateLimit: () => ({ allowed: true, remaining: 19, reset: 1 }),
}));
vi.mock("@/lib/badge-validation", () => ({
  isValidGitHubUsername: () => true,
  isPublicBadgeWidgetEnabled: async () => true,
}));
vi.mock("@/lib/github-request", () => ({ githubRequest: vi.fn() }));
vi.mock("@/lib/gamification/stat-badge", () => ({
  renderCommitsBadge: vi.fn(() => "<svg/>"),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

it("queries and renders the same UTC month across a year rollover", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-31T23:59:59Z"));
  vi.mocked(githubRequest).mockImplementationOnce(async (url) => {
    const query = new URL(String(url)).searchParams.get("q");
    expect(query).toBe("author:octocat author-date:>=2026-12-01");
    vi.setSystemTime(new Date("2027-01-01T00:00:01Z"));
    return Response.json({ total_count: 42 });
  });

  const response = await GET(
    new NextRequest("http://localhost/api/badge/commits?user=octocat")
  );

  expect(response.status).toBe(200);
  expect(githubRequest).toHaveBeenCalledTimes(1);
  expect(renderCommitsBadge).toHaveBeenCalledWith({
    state: "ok",
    commits: 42,
    month: 11,
    year: 2026,
    monthProgress: 1,
  });
});
