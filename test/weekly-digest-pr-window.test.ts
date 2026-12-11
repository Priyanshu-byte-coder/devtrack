import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ githubRequest: vi.fn() }));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/public-profile-data", () => ({
  fetchPublicStreak: vi.fn(),
  fetchPublicContributions: vi.fn(),
  fetchPublicTopLanguages: vi.fn(),
  fetchPublicTopRepos: vi.fn(),
}));

import { fetchWeeklyMergedPrs } from "@/lib/weekly-digest";

function searchResponse(
  items: Array<{ closed_at: string }>,
  totalCount: number,
  incomplete = false
) {
  return new Response(
    JSON.stringify({
      total_count: totalCount,
      incomplete_results: incomplete,
      items,
    }),
    { status: 200, headers: { "content-type": "application/json" } }
  );
}

describe("fetchWeeklyMergedPrs", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T12:00:00.000Z"));
    mocks.githubRequest.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("filters the inclusive calendar-date search to the exact rolling seven-day cutoff", async () => {
    mocks.githubRequest.mockResolvedValue(
      searchResponse(
        [
          { closed_at: "2026-12-04T11:59:59.999Z" },
          { closed_at: "2026-12-04T12:00:00.000Z" },
          { closed_at: "2026-12-11T11:00:00.000Z" },
        ],
        3
      )
    );

    await expect(fetchWeeklyMergedPrs("alice", "token")).resolves.toBe(2);

    const requestUrl = new URL(mocks.githubRequest.mock.calls[0][0]);
    expect(requestUrl.searchParams.get("q")).toContain("merged:>=2026-12-04");
    expect(requestUrl.searchParams.get("per_page")).toBe("100");
  });

  it("loads every search result page before applying the exact cutoff", async () => {
    const firstPage = Array.from({ length: 100 }, () => ({
      closed_at: "2026-12-04T11:00:00.000Z",
    }));
    mocks.githubRequest
      .mockResolvedValueOnce(searchResponse(firstPage, 101))
      .mockResolvedValueOnce(
        searchResponse([{ closed_at: "2026-12-04T13:00:00.000Z" }], 101)
      );

    await expect(fetchWeeklyMergedPrs("alice", "token")).resolves.toBe(1);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    expect(new URL(mocks.githubRequest.mock.calls[1][0]).searchParams.get("page")).toBe("2");
  });

  it("fails instead of returning a truncated count when GitHub marks search incomplete", async () => {
    mocks.githubRequest.mockResolvedValue(
      searchResponse([], 0, true)
    );

    await expect(fetchWeeklyMergedPrs("alice", "token")).rejects.toThrow(
      "Weekly PR count unavailable or incomplete"
    );
  });
});
