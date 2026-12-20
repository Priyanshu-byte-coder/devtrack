import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  supabaseFrom: vi.fn(),
  decryptToken: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/crypto", () => ({ decryptToken: mocks.decryptToken }));
vi.stubGlobal("fetch", mocks.fetch);

import {
  fetchGitLabPushCounts,
  loadGitLabCredential,
  verifyGitLabToken,
} from "@/lib/gitlab";

function gitlabResponse(
  body: unknown,
  { status = 200, nextPage = "" }: { status?: number; nextPage?: string } = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "x-next-page": nextPage },
  });
}

function push(createdAt: string, commitCount: number) {
  return { created_at: createdAt, push_data: { commit_count: commitCount } };
}

function requestedUrl(call: number): URL {
  return new URL(mocks.fetch.mock.calls[call][0] as string);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("verifyGitLabToken", () => {
  it("returns the GitLab user when the token can read events", async () => {
    mocks.fetch
      .mockResolvedValueOnce(gitlabResponse({ id: 42, username: "alice" }))
      .mockResolvedValueOnce(gitlabResponse([]));

    await expect(verifyGitLabToken("glpat-good")).resolves.toEqual({
      id: 42,
      username: "alice",
    });
    expect(requestedUrl(0).pathname).toBe("/api/v4/user");
    expect(requestedUrl(1).pathname).toBe("/api/v4/events");
    expect(mocks.fetch.mock.calls[0][1].headers).toEqual({
      Authorization: "Bearer glpat-good",
    });
  });

  it("rejects a token GitLab refuses", async () => {
    mocks.fetch.mockResolvedValueOnce(gitlabResponse({}, { status: 401 }));

    await expect(verifyGitLabToken("glpat-bad")).resolves.toBeNull();
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("rejects a token without the read_api scope", async () => {
    mocks.fetch
      .mockResolvedValueOnce(gitlabResponse({ id: 42, username: "alice" }))
      .mockResolvedValueOnce(gitlabResponse({}, { status: 403 }));

    await expect(verifyGitLabToken("glpat-read-user")).resolves.toBeNull();
  });

  it("returns null when GitLab cannot be reached", async () => {
    mocks.fetch.mockRejectedValueOnce(new Error("timeout"));

    await expect(verifyGitLabToken("glpat-good")).resolves.toBeNull();
  });
});

describe("fetchGitLabPushCounts", () => {
  it("counts commits per local day in the requested time zone", async () => {
    mocks.fetch.mockResolvedValueOnce(
      gitlabResponse([
        // 20:00 UTC on Oct 4 is already Oct 5 in Kolkata (UTC+5:30).
        push("2026-10-04T20:00:00Z", 2),
        push("2026-10-05T03:00:00Z", 1),
        push("2026-10-06T10:00:00Z", 4),
      ])
    );

    const counts = await fetchGitLabPushCounts("glpat-good", {
      since: "2026-10-01",
      until: "2026-10-10",
      timeZone: "Asia/Kolkata",
    });

    expect(counts).toEqual({ "2026-10-05": 3, "2026-10-06": 4 });
  });

  it("keeps only days inside the range and skips pushes without commits", async () => {
    mocks.fetch.mockResolvedValueOnce(
      gitlabResponse([
        push("2026-09-30T12:00:00Z", 5),
        push("2026-10-01T12:00:00Z", 1),
        push("2026-10-02T12:00:00Z", 0),
        { created_at: "2026-10-03T12:00:00Z" },
        push("2026-10-10T12:00:00Z", 2),
        push("2026-10-11T12:00:00Z", 9),
      ])
    );

    const counts = await fetchGitLabPushCounts("glpat-good", {
      since: "2026-10-01",
      until: "2026-10-10",
      timeZone: "UTC",
    });

    expect(counts).toEqual({ "2026-10-01": 1, "2026-10-10": 2 });
  });

  it("asks GitLab for push events around the range", async () => {
    mocks.fetch.mockResolvedValueOnce(gitlabResponse([]));

    await fetchGitLabPushCounts("glpat-good", {
      since: "2026-10-01",
      until: "2026-10-10",
      timeZone: "UTC",
    });

    const url = requestedUrl(0);
    expect(url.pathname).toBe("/api/v4/events");
    expect(url.searchParams.get("action")).toBe("pushed");
    expect(url.searchParams.get("after")).toBe("2026-09-29");
    expect(url.searchParams.get("before")).toBe("2026-10-12");
  });

  it("follows x-next-page until the last page", async () => {
    mocks.fetch
      .mockResolvedValueOnce(
        gitlabResponse([push("2026-10-05T12:00:00Z", 1)], { nextPage: "2" })
      )
      .mockResolvedValueOnce(gitlabResponse([push("2026-10-04T12:00:00Z", 2)]));

    const counts = await fetchGitLabPushCounts("glpat-good", {
      since: "2026-10-01",
      timeZone: "UTC",
    });

    expect(counts).toEqual({ "2026-10-05": 1, "2026-10-04": 2 });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(requestedUrl(1).searchParams.get("page")).toBe("2");
    expect(requestedUrl(0).searchParams.has("before")).toBe(false);
  });

  it("throws when GitLab returns an error", async () => {
    mocks.fetch.mockResolvedValueOnce(gitlabResponse({}, { status: 401 }));

    await expect(
      fetchGitLabPushCounts("glpat-revoked", {
        since: "2026-10-01",
        timeZone: "UTC",
      })
    ).rejects.toThrow("401");
  });
});

describe("loadGitLabCredential", () => {
  function storedRow(result: { data: unknown; error: unknown }) {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: vi.fn().mockResolvedValue(result),
    };
    mocks.supabaseFrom.mockReturnValue(chain);
  }

  it("returns the decrypted token and GitLab user id", async () => {
    storedRow({
      data: { gitlab_user_id: 42, access_token: "enc", token_iv: "iv" },
      error: null,
    });
    mocks.decryptToken.mockReturnValue("glpat-good");

    await expect(loadGitLabCredential("user-1")).resolves.toEqual({
      token: "glpat-good",
      gitlabUserId: 42,
    });
    expect(mocks.supabaseFrom).toHaveBeenCalledWith("gitlab_credentials");
    expect(mocks.decryptToken).toHaveBeenCalledWith("enc", "iv");
  });

  it("returns null when nothing is connected", async () => {
    storedRow({ data: null, error: null });

    await expect(loadGitLabCredential("user-1")).resolves.toBeNull();
  });

  it("returns null when the token cannot be decrypted", async () => {
    storedRow({
      data: { gitlab_user_id: 42, access_token: "enc", token_iv: "iv" },
      error: null,
    });
    mocks.decryptToken.mockReturnValue(null);

    await expect(loadGitLabCredential("user-1")).resolves.toBeNull();
  });

  it("returns null when the database read fails", async () => {
    storedRow({ data: null, error: { message: "down" } });
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(loadGitLabCredential("user-1")).resolves.toBeNull();
  });
});
