import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/languages/route";
import { cacheDelete, cacheGet, metricsCacheKey } from "@/lib/metrics-cache";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  collectAuthorCommits: vi.fn(),
  githubRequest: vi.fn(),
  resolveAppUser: vi.fn(),
  getAllAccounts: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: vi.fn(),
  getAllAccounts: mocks.getAllAccounts,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: vi.fn() },
}));

vi.mock("@/lib/github-search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-search")>();
  return {
    ...actual,
    collectAuthorCommits: mocks.collectAuthorCommits,
  };
});

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

describe("GET /api/metrics/languages cache integrity", () => {
  const userId = "gh-lang-cache-1";

  beforeEach(async () => {
    vi.clearAllMocks();
    await cacheDelete(
      metricsCacheKey(userId, "languages", { accountId: undefined, days: 90 })
    );
    await cacheDelete(
      metricsCacheKey(userId, "repo_languages" as never, {
        repoName: "octocat/ok-repo",
      })
    );
    await cacheDelete(
      metricsCacheKey(userId, "repo_languages" as never, {
        repoName: "octocat/flaky-repo",
      })
    );

    mocks.getServerSession.mockResolvedValue({
      accessToken: "test-token",
      githubLogin: "octocat",
      githubId: userId,
    });

    mocks.collectAuthorCommits.mockResolvedValue({
      items: [
        {
          commit: { author: { date: new Date().toISOString() } },
          repository: { full_name: "octocat/ok-repo" },
        },
        {
          commit: { author: { date: new Date().toISOString() } },
          repository: { full_name: "octocat/flaky-repo" },
        },
      ],
    });
  });

  it("does not cache failed per-repo language responses or incomplete aggregates", async () => {
    let flakyShouldFail = true;
    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url.includes("octocat/ok-repo")) {
        return new Response(JSON.stringify({ TypeScript: 1000 }), {
          status: 200,
        });
      }
      if (flakyShouldFail) {
        return new Response("Forbidden", { status: 403 });
      }
      return new Response(JSON.stringify({ Rust: 500 }), { status: 200 });
    });

    const firstRes = await GET(
      new NextRequest("http://localhost/api/metrics/languages")
    );
    expect(firstRes.status).toBe(200);
    const firstBody = await firstRes.json();
    expect(firstBody.isComplete).toBe(false);
    expect(firstBody.failedRepositoriesCount).toBe(1);
    expect(firstBody.languages.map((l: { name: string }) => l.name)).toEqual([
      "TypeScript",
    ]);

    flakyShouldFail = false;

    const retryRes = await GET(
      new NextRequest("http://localhost/api/metrics/languages")
    );
    expect(retryRes.status).toBe(200);
    const retryBody = await retryRes.json();
    expect(retryBody.isComplete).toBe(true);
    expect(retryBody.failedRepositoriesCount).toBe(0);
    const langNames = retryBody.languages.map((l: { name: string }) => l.name);
    expect(langNames).toHaveLength(2);
    expect(langNames).toEqual(expect.arrayContaining(["TypeScript", "Rust"]));
  });

  describe("combined mode", () => {
    const appUserId = "app-user-lang-combined-1";
    const primaryAccount = {
      githubId: "gh-combined-acc-a",
      githubLogin: "octocat-a",
      token: "token-a",
    };
    const secondaryAccount = {
      githubId: "gh-combined-acc-b",
      githubLogin: "octocat-b",
      token: "token-b",
    };
    const combinedKey = metricsCacheKey(appUserId, "languages", {
      accountId: "combined",
      days: 90,
    });

    const commitItem = (repoName: string) => ({
      commit: { author: { date: new Date().toISOString() } },
      repository: { full_name: repoName },
    });

    beforeEach(async () => {
      await cacheDelete(combinedKey);
      for (const acc of [primaryAccount, secondaryAccount]) {
        await cacheDelete(
          metricsCacheKey(acc.githubId, "languages", {
            accountId: acc.githubId,
            days: 90,
            weighting: "commits",
          })
        );
      }
      const repoKeys: Array<[string, string]> = [
        [primaryAccount.githubId, "octocat-a/ok-repo"],
        [secondaryAccount.githubId, "octocat-b/ok-repo"],
        [secondaryAccount.githubId, "octocat-b/flaky-repo"],
        [secondaryAccount.githubId, "octocat-b/extra-repo"],
        ...Array.from({ length: 21 }, (_, i): [string, string] => [
          primaryAccount.githubId,
          `octocat-a/repo-${i + 1}`,
        ]),
      ];
      for (const [accountId, repoName] of repoKeys) {
        await cacheDelete(
          metricsCacheKey(accountId, "repo_languages" as never, { repoName })
        );
      }

      mocks.getServerSession.mockResolvedValue({
        accessToken: primaryAccount.token,
        githubLogin: primaryAccount.githubLogin,
        githubId: primaryAccount.githubId,
      });
      mocks.resolveAppUser.mockResolvedValue({ id: appUserId });
      mocks.getAllAccounts.mockResolvedValue([
        primaryAccount,
        secondaryAccount,
      ]);
    });

    it("does not cache combined response when a linked account fails, and recovers on retry", async () => {
      let secondaryShouldFail = true;
      mocks.collectAuthorCommits.mockImplementation(async (login: string) => {
        if (login === primaryAccount.githubLogin) {
          return { items: [commitItem("octocat-a/ok-repo")], complete: true };
        }
        if (secondaryShouldFail) {
          throw new Error("GitHub API 500");
        }
        return { items: [commitItem("octocat-b/ok-repo")], complete: true };
      });
      mocks.githubRequest.mockImplementation(async (url: string) => {
        if (url.includes("octocat-a/ok-repo")) {
          return new Response(JSON.stringify({ TypeScript: 1000 }), {
            status: 200,
          });
        }
        if (url.includes("octocat-b/ok-repo")) {
          return new Response(JSON.stringify({ Go: 1000 }), { status: 200 });
        }
        return new Response("Not Found", { status: 404 });
      });

      const firstRes = await GET(
        new NextRequest(
          "http://localhost/api/metrics/languages?accountId=combined"
        )
      );
      expect(firstRes.status).toBe(200);
      const firstBody = await firstRes.json();
      expect(firstBody.isComplete).toBe(false);
      expect(firstBody.partialReason).toContain("linked account");
      expect(firstBody.languages.map((l: { name: string }) => l.name)).toEqual([
        "TypeScript",
      ]);
      expect(await cacheGet(combinedKey)).toBeNull();

      secondaryShouldFail = false;

      const retryRes = await GET(
        new NextRequest(
          "http://localhost/api/metrics/languages?accountId=combined"
        )
      );
      expect(retryRes.status).toBe(200);
      const retryBody = await retryRes.json();
      expect(retryBody.isComplete).toBe(true);
      expect(retryBody.languages.map((l: { name: string }) => l.name)).toEqual(
        expect.arrayContaining(["TypeScript", "Go"])
      );
      expect(mocks.getAllAccounts).toHaveBeenCalledTimes(2);
    });

    it("does not cache combined response when a repository language lookup fails, and retries", async () => {
      let flakyShouldFail = true;
      mocks.collectAuthorCommits.mockImplementation(async (login: string) => {
        if (login === primaryAccount.githubLogin) {
          return { items: [commitItem("octocat-a/ok-repo")], complete: true };
        }
        return { items: [commitItem("octocat-b/flaky-repo")], complete: true };
      });
      mocks.githubRequest.mockImplementation(async (url: string) => {
        if (url.includes("octocat-a/ok-repo")) {
          return new Response(JSON.stringify({ TypeScript: 1000 }), {
            status: 200,
          });
        }
        if (flakyShouldFail) {
          return new Response("Internal Server Error", { status: 500 });
        }
        return new Response(JSON.stringify({ Rust: 500 }), { status: 200 });
      });

      const firstRes = await GET(
        new NextRequest(
          "http://localhost/api/metrics/languages?accountId=combined"
        )
      );
      expect(firstRes.status).toBe(200);
      const firstBody = await firstRes.json();
      expect(firstBody.isComplete).toBe(false);
      expect(firstBody.failedRepositoriesCount).toBe(1);
      expect(await cacheGet(combinedKey)).toBeNull();

      flakyShouldFail = false;

      const retryRes = await GET(
        new NextRequest(
          "http://localhost/api/metrics/languages?accountId=combined"
        )
      );
      expect(retryRes.status).toBe(200);
      const retryBody = await retryRes.json();
      expect(retryBody.isComplete).toBe(true);
      expect(retryBody.failedRepositoriesCount).toBe(0);
      expect(retryBody.languages.map((l: { name: string }) => l.name)).toEqual(
        expect.arrayContaining(["TypeScript", "Rust"])
      );
      expect(mocks.getAllAccounts).toHaveBeenCalledTimes(2);
    });

    it("does not cache combined response when commit timeline is incomplete, and retries", async () => {
      let secondaryIncomplete = true;
      mocks.collectAuthorCommits.mockImplementation(async (login: string) => {
        if (login === primaryAccount.githubLogin) {
          return { items: [commitItem("octocat-a/ok-repo")], complete: true };
        }
        if (secondaryIncomplete) {
          return {
            items: [commitItem("octocat-b/ok-repo")],
            complete: false,
            partialReason: "Search capped at 1000 commits.",
          };
        }
        return {
          items: [
            commitItem("octocat-b/ok-repo"),
            commitItem("octocat-b/extra-repo"),
          ],
          complete: true,
        };
      });
      mocks.githubRequest.mockImplementation(async (url: string) => {
        if (url.includes("octocat-a/ok-repo")) {
          return new Response(JSON.stringify({ TypeScript: 1000 }), {
            status: 200,
          });
        }
        if (url.includes("octocat-b/ok-repo")) {
          return new Response(JSON.stringify({ Go: 1000 }), { status: 200 });
        }
        if (url.includes("octocat-b/extra-repo")) {
          return new Response(JSON.stringify({ Python: 1000 }), {
            status: 200,
          });
        }
        return new Response("Not Found", { status: 404 });
      });

      const firstRes = await GET(
        new NextRequest(
          "http://localhost/api/metrics/languages?accountId=combined"
        )
      );
      expect(firstRes.status).toBe(200);
      const firstBody = await firstRes.json();
      expect(firstBody.isComplete).toBe(false);
      expect(firstBody.partialReason).toBe("Search capped at 1000 commits.");
      expect(await cacheGet(combinedKey)).toBeNull();

      secondaryIncomplete = false;

      const retryRes = await GET(
        new NextRequest(
          "http://localhost/api/metrics/languages?accountId=combined"
        )
      );
      expect(retryRes.status).toBe(200);
      const retryBody = await retryRes.json();
      expect(retryBody.isComplete).toBe(true);
      expect(retryBody.partialReason).toBeUndefined();
      expect(retryBody.languages.map((l: { name: string }) => l.name)).toEqual(
        expect.arrayContaining(["TypeScript", "Go", "Python"])
      );
      expect(mocks.getAllAccounts).toHaveBeenCalledTimes(2);
    });

    it("caches combined response when only repositories are omitted", async () => {
      mocks.collectAuthorCommits.mockImplementation(async (login: string) => {
        if (login === primaryAccount.githubLogin) {
          return {
            items: Array.from({ length: 21 }, (_, i) =>
              commitItem(`octocat-a/repo-${i + 1}`)
            ),
            complete: true,
          };
        }
        return { items: [commitItem("octocat-b/ok-repo")], complete: true };
      });
      mocks.githubRequest.mockImplementation(async (url: string) => {
        if (url.includes("octocat-b/ok-repo")) {
          return new Response(JSON.stringify({ Go: 1000 }), { status: 200 });
        }
        return new Response(JSON.stringify({ TypeScript: 1000 }), {
          status: 200,
        });
      });

      const firstRes = await GET(
        new NextRequest(
          "http://localhost/api/metrics/languages?accountId=combined"
        )
      );
      expect(firstRes.status).toBe(200);
      const firstBody = await firstRes.json();
      expect(firstBody.isComplete).toBe(false);
      expect(firstBody.omittedRepositoriesCount).toBe(1);
      expect(firstBody.failedRepositoriesCount).toBe(0);
      expect(await cacheGet(combinedKey)).toEqual(firstBody);

      const secondRes = await GET(
        new NextRequest(
          "http://localhost/api/metrics/languages?accountId=combined"
        )
      );
      expect(secondRes.status).toBe(200);
      const secondBody = await secondRes.json();
      expect(secondBody).toEqual(firstBody);
      expect(mocks.getAllAccounts).toHaveBeenCalledTimes(1);
    });
  });
});
