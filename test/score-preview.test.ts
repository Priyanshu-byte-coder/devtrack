import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchScorePreview, type ScorePreview } from "@/lib/score-preview";

describe("fetchScorePreview", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports a network failure with a readable message", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(fetchScorePreview("octocat")).rejects.toThrow(
      "Couldn't reach DevTrack. Try again."
    );
  });

  it("maps a known API error code to its specific message", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: "not-found" }, { status: 404 })
    );

    await expect(fetchScorePreview("octocat")).rejects.toThrow(
      "No public GitHub user by that name (or their profile is private)."
    );
  });

  it("uses the generic message for an unknown API error code", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: "unexpected" }, { status: 500 })
    );

    await expect(fetchScorePreview("octocat")).rejects.toThrow(
      "Something went wrong. Try again."
    );
  });

  it("returns the successful response body and encodes the login", async () => {
    const preview: ScorePreview = {
      login: "octocat",
      name: "The Octocat",
      member: true,
      tier: "gold",
      level: 12,
      rank: 42,
      rankEstimated: false,
      players: 1000,
      streak: 5,
      contributions: 120,
      prs: 15,
      topLanguage: "TypeScript",
    };
    fetchMock.mockResolvedValueOnce(Response.json(preview));

    await expect(fetchScorePreview("octocat+test")).resolves.toEqual(preview);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/score-preview?user=octocat%2Btest"
    );
  });
});
