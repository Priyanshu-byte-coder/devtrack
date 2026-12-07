import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  githubRequest: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.from },
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

import { syncGitHubAchievementsForUser } from "@/lib/github-achievements";

describe("syncGitHubAchievementsForUser scrape failures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.upsert.mockResolvedValue({ error: null });
    mocks.from.mockReturnValue({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: null,
            error: { code: "PGRST116" },
          }),
        }),
      }),
      upsert: mocks.upsert,
    });
    mocks.githubRequest.mockRejectedValue(new Error("GitHub is unavailable"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns an unavailable error when no cached achievements exist", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await syncGitHubAchievementsForUser({
      userId: "user-1",
      githubLogin: "octocat",
    });

    expect(result.achievements).toEqual([]);
    expect(result.error).toBe("GitHub is unavailable");
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ fetch_error: "GitHub is unavailable" }),
      { onConflict: "user_id" }
    );
  });
});
