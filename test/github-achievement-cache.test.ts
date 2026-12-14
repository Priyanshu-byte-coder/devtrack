import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  syncGitHubAchievementsForUser,
  type GitHubAchievement,
} from "@/lib/github-achievements";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));

type CacheRow = {
  user_id: string;
  github_id?: string;
  linked_account_id?: string | null;
  github_login: string;
  achievements: GitHubAchievement[];
  synced_at: string;
  fetch_error: string | null;
};

const primary = {
  userId: "devtrack-1",
  githubId: "101",
  githubLogin: "primary-dev",
};
const linked = {
  userId: "devtrack-1",
  githubId: "202",
  githubLogin: "linked-dev",
  linkedAccountId: "link-1",
};
const rows: CacheRow[] = [];
const logins = new Map<string, string>();
const profiles = new Map<string, string>();
const startTime = new Date("2026-12-15T00:00:00Z").getTime();
const ttl = 6 * 60 * 60 * 1000;
let writeError: string | null;

function profileHtml(id: string, login: string, slug: string, title: string) {
  return `<meta name="octolytics-dimension-user_id" content="${id}">
    <img src="https://github.githubassets.com/assets/${slug}-bronze-a37accb528d1.png"
      data-hovercard-type="achievement"
      data-hovercard-url="/users/${login}/achievements/${slug}/detail?hovercard=1"
      alt="Achievement: ${title}" class="achievement-badge-sidebar">`;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(startTime);
  rows.length = 0;
  writeError = null;
  logins.clear();
  profiles.clear();
  vi.resetAllMocks();
  mocks.from.mockImplementation((table: string) => {
    expect(table).toBe("user_github_achievements");
    const filters = new Map<keyof CacheRow, string>();
    const read = async (optional: boolean) => {
      const matches = rows.filter((row) =>
        [...filters].every(([column, value]) => row[column] === value)
      );
      return matches.length === 1
        ? { data: matches[0], error: null }
        : {
            data: null,
            error:
              optional && matches.length === 0 ? null : { code: "PGRST116" },
          };
    };
    const query = {
      eq: (column: keyof CacheRow, value: string) => {
        filters.set(column, value);
        return query;
      },
      single: () => read(false),
      maybeSingle: () => read(true),
    };
    return {
      select: () => query,
      upsert: async (row: CacheRow, { onConflict }: { onConflict: string }) => {
        expect(["user_id", "user_id,github_id"]).toContain(onConflict);
        if (writeError) return { error: { message: writeError } };
        const index = rows.findIndex(
          (cached) =>
            cached.user_id === row.user_id &&
            (onConflict === "user_id" || cached.github_id === row.github_id)
        );
        if (index === -1) rows.push(row);
        else rows[index] = row;
        return { error: null };
      },
    };
  });

  logins.set("101", "primary-dev");
  logins.set("202", "linked-dev");
  profiles.set(
    "/primary-dev",
    profileHtml("101", "primary-dev", "pull-shark", "Pull Shark")
  );
  profiles.set(
    "/linked-dev",
    profileHtml("202", "linked-dev", "starstruck", "Starstruck")
  );
  mocks.githubRequest.mockImplementation(async (url: string) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === "api.github.com" && pathname.startsWith("/user/")) {
      const id = pathname.slice("/user/".length);
      const login = logins.get(id);
      return login
        ? Response.json({ id: Number(id), login })
        : new Response(null, { status: 404 });
    }
    if (hostname !== "github.com")
      throw new Error(`Unexpected GitHub URL: ${url}`);
    const html = profiles.get(pathname);
    return html === undefined
      ? new Response(null, { status: 503 })
      : new Response(html);
  });
});

afterEach(() => vi.useRealTimers());

describe("GitHub achievement cache", () => {
  it("fetches linked account B instead of reusing account A's fresh badges", async () => {
    const first = await syncGitHubAchievementsForUser(primary);
    expect(first.achievements.map(({ slug }) => slug)).toEqual(["pull-shark"]);

    const second = await syncGitHubAchievementsForUser(linked);
    expect(second.achievements.map(({ slug }) => slug)).toEqual(["starstruck"]);
    expect(second.achievements[0]?.url).toContain("github.com/linked-dev?");
    expect(rows).toHaveLength(2);
    expect(
      rows.find(({ github_id }) => github_id === linked.githubId)
        ?.linked_account_id
    ).toBe("link-1");
    expect(await syncGitHubAchievementsForUser(primary)).toEqual(first);
    expect(await syncGitHubAchievementsForUser(linked)).toEqual(second);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(4);
  });

  it("refreshes only the account whose cache has expired", async () => {
    await syncGitHubAchievementsForUser(primary);
    vi.setSystemTime(startTime + 1_000);
    const linkedResult = await syncGitHubAchievementsForUser(linked);
    vi.setSystemTime(startTime + ttl);
    profiles.set(
      "/primary-dev",
      profileHtml("101", "primary-dev", "quickdraw", "Quickdraw")
    );

    expect(
      (await syncGitHubAchievementsForUser(primary)).achievements[0]?.slug
    ).toBe("quickdraw");
    expect(await syncGitHubAchievementsForUser(linked)).toEqual(linkedResult);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(6);
  });

  it("keeps both rows when cold syncs for one user complete in reverse order", async () => {
    const fetch = mocks.githubRequest.getMockImplementation();
    const firstRequest = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    mocks.githubRequest.mockImplementation(async (url: string) => {
      if (url === "https://github.com/primary-dev") {
        firstRequest.resolve();
        await release.promise;
      }
      return fetch?.(url);
    });

    const first = syncGitHubAchievementsForUser(primary);
    await firstRequest.promise;
    try {
      expect(
        (await syncGitHubAchievementsForUser(linked)).achievements[0]?.slug
      ).toBe("starstruck");
    } finally {
      release.resolve();
    }
    expect((await first).achievements[0]?.slug).toBe("pull-shark");
    expect(rows.map(({ github_id }) => github_id)).toEqual(["202", "101"]);
  });

  it("forces a refresh into the same row and follows a username change via the stable ID", async () => {
    await syncGitHubAchievementsForUser(primary);
    logins.set("101", "renamed-dev");
    profiles.set(
      "/renamed-dev",
      profileHtml("101", "renamed-dev", "pull-shark", "Pull Shark")
    );
    profiles.set(
      "/primary-dev",
      profileHtml("303", "primary-dev", "starstruck", "Starstruck")
    );

    const result = await syncGitHubAchievementsForUser({
      ...primary,
      force: true,
    });
    expect(result.achievements[0]?.url).toContain("github.com/renamed-dev?");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      github_id: "101",
      github_login: "renamed-dev",
    });
    expect(
      mocks.githubRequest.mock.calls.filter(
        ([url]) => url === "https://github.com/primary-dev"
      )
    ).toHaveLength(1);
    expect(mocks.githubRequest.mock.calls.at(-1)?.[0]).toBe(
      "https://github.com/renamed-dev"
    );
  });

  it("returns only the requested account's stale cache and never writes a failed fetch", async () => {
    await syncGitHubAchievementsForUser(primary);
    const firstLinked = await syncGitHubAchievementsForUser(linked);
    vi.setSystemTime(startTime + ttl);
    profiles.delete("/linked-dev");

    expect(await syncGitHubAchievementsForUser(linked)).toEqual({
      ...firstLinked,
      error: "GitHub profile fetch error: 503",
    });
    expect(rows[1]?.synced_at).toBe(firstLinked.syncedAt);
    expect(rows[1]?.fetch_error).toBeNull();

    const cold = await syncGitHubAchievementsForUser({
      ...linked,
      userId: "devtrack-2",
    });
    expect(cold).toEqual({
      achievements: [],
      syncedAt: null,
      error: "GitHub profile fetch error: 503",
    });
    expect(rows).toHaveLength(2);
  });

  it("discards HTML for a different ID even if the requested login was resolved successfully", async () => {
    const first = await syncGitHubAchievementsForUser(primary);
    profiles.set(
      "/primary-dev",
      profileHtml("303", "primary-dev", "starstruck", "Starstruck")
    );

    expect(
      await syncGitHubAchievementsForUser({ ...primary, force: true })
    ).toEqual({
      ...first,
      error: "GitHub profile identity could not be verified",
    });
    expect(rows[0]?.achievements).toEqual(first.achievements);
  });

  it("keeps a newer successful refresh when an overlapping fetch fails", async () => {
    await syncGitHubAchievementsForUser(primary);
    const started = Promise.withResolvers<void>();
    const delayed = Promise.withResolvers<Response>();
    mocks.githubRequest.mockImplementationOnce(async () => {
      started.resolve();
      return delayed.promise;
    });

    const failing = syncGitHubAchievementsForUser({ ...primary, force: true });
    await started.promise;
    try {
      profiles.set(
        "/primary-dev",
        profileHtml("101", "primary-dev", "quickdraw", "Quickdraw")
      );
      expect(
        (await syncGitHubAchievementsForUser({ ...primary, force: true }))
          .achievements[0]?.slug
      ).toBe("quickdraw");
    } finally {
      delayed.resolve(new Response(null, { status: 503 }));
    }
    expect((await failing).error).toBe("GitHub account lookup error: 503");
    expect(rows[0]?.achievements[0]?.slug).toBe("quickdraw");
  });

  it("returns fetched badges for the right account if the cache upsert fails", async () => {
    await syncGitHubAchievementsForUser(primary);
    writeError = "database unavailable";

    const result = await syncGitHubAchievementsForUser(linked);
    expect(result.achievements[0]?.slug).toBe("starstruck");
    expect(result.error).toBe(writeError);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.github_id).toBe(primary.githubId);
  });

  it("caches an empty successful result independently of another user's cache", async () => {
    await syncGitHubAchievementsForUser(primary);
    const other = { ...primary, userId: "devtrack-2" };
    profiles.set(
      "/primary-dev",
      '<meta name="octolytics-dimension-user_id" content="101">'
    );

    const empty = await syncGitHubAchievementsForUser(other);
    expect(empty).toEqual({
      achievements: [],
      syncedAt: new Date(startTime).toISOString(),
      error: null,
    });
    expect(await syncGitHubAchievementsForUser(other)).toEqual(empty);
    expect(
      (await syncGitHubAchievementsForUser(primary)).achievements[0]?.slug
    ).toBe("pull-shark");
    expect(mocks.githubRequest).toHaveBeenCalledTimes(4);
  });
});
