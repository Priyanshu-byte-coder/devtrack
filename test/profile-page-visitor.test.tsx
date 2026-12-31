import type { ReactElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: null as { githubLogin: string } | null,
  membership: "out",
  lookup: null as unknown,
  sharedStreak: vi.fn(),
  sharedLevel: vi.fn(),
  studio: vi.fn(),
  progress: null as unknown,
  rankRow: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  notFound: () => {
    throw new Error("not found");
  },
  permanentRedirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("@/lib/server-session", () => ({
  getServerSession: async () => mocks.session,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/leaderboard-membership", () => ({
  leaderboardMembership: async () => mocks.membership,
}));
vi.mock("@/lib/supabase", () => ({ getUserByGithubId: vi.fn() }));
vi.mock("@/lib/leaderboard", () => ({ getLeaderboardData: vi.fn() }));
vi.mock("@/lib/public-profile-cache", () => ({
  getProfileForPage: async () => mocks.lookup,
  getPublicProfileForPage: async () =>
    (mocks.lookup as { profile: unknown }).profile,
}));
vi.mock("@/lib/gamification/queries", () => ({
  getProgressForLogin: async () => mocks.progress,
  getScoreHistoryForLogin: async () => null,
}));
vi.mock("@/lib/gamification/live-rank", () => ({
  getRankRow: async () => mocks.rankRow,
}));
vi.mock("@/lib/gamification/hall-of-fame", () => ({
  getHallOfFameForLogin: async () => null,
}));
vi.mock("@/components/profile/YearWheel", () => ({ default: () => null }));
vi.mock("@/components/GitHubAchievements", () => ({ default: () => null }));
vi.mock("@/components/ShareProfileSection", () => ({
  default: ({
    streak,
    rank,
    studio,
  }: {
    streak: number;
    rank: { level: number | null } | null;
    studio: unknown;
  }) => {
    mocks.studio(studio);
    mocks.sharedStreak(streak);
    mocks.sharedLevel(rank?.level);
    return null;
  },
}));

import PublicProfilePage, {
  generateMetadata,
} from "@/app/u/[username]/(profile)/page";
import {
  filterPublicProfileData,
  type PublicProfileData,
} from "@/lib/public-profile-data";

const FULL_PROFILE: PublicProfileData = {
  username: "Dev",
  bio: null,
  isSponsor: false,
  memberSince: null,
  publicWidgets: ["contributions"],
  publicGists: 0,
  repos: [
    { name: "dev/app", commits: 7123, url: "https://github.com/dev/app" },
    { name: "dev/site", commits: 7045, url: "https://github.com/dev/site" },
  ],
  spotlightRepos: [
    {
      name: "dev/pin",
      description: null,
      url: "https://github.com/dev/pin",
      stargazerCount: 3,
      forkCount: 1,
      primaryLanguage: null,
      sparkline: [7000, 11],
    },
  ],
  contributions: { days: 30, total: 7300, data: {} },
  streak: {
    current: 7400,
    longest: 7500,
    lastCommitDate: null,
    totalActiveDays: 7600,
    freezeDates: [],
  },
  topLanguages: [],
  pullRequests: 7700,
  achievements: [],
  weeklyGoalProgress: null,
};

/** What the profile cache returns for a member who hides every widget. */
const HIDDEN_PROFILE = filterPublicProfileData({
  ...FULL_PROFILE,
  publicWidgets: [],
});

const props = (username = "dev") => ({
  params: Promise.resolve({ username }),
  searchParams: Promise.resolve({}),
});

async function renderPage() {
  return render((await PublicProfilePage(props())) as ReactElement);
}

const band = () => screen.queryByRole("region", { name: "What's your rank?" });

beforeEach(() => {
  mocks.session = null;
  mocks.lookup = { kind: "member", profile: HIDDEN_PROFILE };
  mocks.sharedStreak.mockClear();
  mocks.sharedLevel.mockClear();
  mocks.studio.mockClear();
  mocks.progress = null;
  mocks.rankRow = null;
});
afterEach(cleanup);

describe("profile page", () => {
  it("works for a member who hides every widget", async () => {
    await renderPage();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("@Dev");
    expect(screen.queryByText("Day streak")).toBeNull();
    expect(mocks.sharedStreak).toHaveBeenCalledWith(0);
  });

  it("lists repositories without commit counts when those are hidden", async () => {
    const { container } = await renderPage();
    for (const name of ["app", "site", "pin"])
      expect(screen.getByRole("link", { name })).toBeTruthy();
    // Every number in the fixture that must stay hidden is 7,000 or more.
    expect(container.innerHTML).not.toMatch(/7,?\d{3}/);
    expect(container.innerHTML).not.toContain("--lane");
    expect(screen.queryByLabelText(/^Commits per day/)).toBeNull();
    expect(container.textContent).not.toMatch(/\d\s*commits?\b/);
  });

  it("shows commits per repository when contributions are public", async () => {
    mocks.lookup = {
      kind: "member",
      profile: filterPublicProfileData(FULL_PROFILE),
    };
    const { container } = await renderPage();
    expect(container.textContent).toContain("7,123 commits");
    expect(container.textContent).toContain("7,011 commits");
    expect(screen.getByLabelText(/^Commits per day/)).toBeTruthy();
  });

  it.each([
    { shown: true, publicWidgets: ["contributions"] as const },
    { shown: false, publicWidgets: ["streak", "prs"] as const },
  ])(
    "shows XP and level only with contributions ($publicWidgets)",
    async ({ shown, publicWidgets }) => {
      mocks.lookup = {
        kind: "member",
        profile: filterPublicProfileData({
          ...FULL_PROFILE,
          publicWidgets: [...publicWidgets],
        }),
      };
      mocks.progress = { xp: 9620, level: 22, tier: "gold" };
      mocks.rankRow = {
        rank: 3,
        total: 50,
        tier: "gold",
        scoreV2: 640,
        previousRank: null,
        hasPrevious: false,
        level: 22,
      };
      const { container } = await renderPage();
      expect(/9,620 XP/.test(container.textContent ?? "")).toBe(shown);
      expect(/Level \d/.test(container.textContent ?? "")).toBe(shown);
      expect(mocks.sharedLevel).toHaveBeenCalledWith(shown ? 22 : null);
    }
  );

  it("gives only the owner the share studio, without hidden numbers", async () => {
    mocks.rankRow = {
      rank: 3,
      total: 50,
      tier: "gold",
      scoreV2: 640,
      previousRank: null,
      hasPrevious: false,
      level: 22,
      streak: 7400,
      commits: 7300,
      prs: 96,
    };
    await renderPage();
    expect(mocks.studio).toHaveBeenLastCalledWith(null);
    cleanup();

    mocks.session = { githubLogin: "dev" };
    await renderPage();
    const [studio] = mocks.studio.mock.lastCall!;
    expect(studio.hidden).toEqual(["streak", "commits", "level", "opensource"]);
    expect(studio.card).toMatchObject({ login: "dev", rank: 3, prs: 96 });
    expect(JSON.stringify(studio)).not.toMatch(/7\d{3}|22/);
  });

  it("asks signed-out visitors to join, after the hero", async () => {
    await renderPage();
    const section = band();
    expect(section).not.toBeNull();
    expect(
      within(section!)
        .getByRole("link", { name: "Sign in with GitHub" })
        .getAttribute("href")
    ).toBe("/api/auth/signin/github?callbackUrl=/claim");
    expect(within(section!).getByRole("textbox")).toBeTruthy();
    expect(section!.previousElementSibling?.tagName).toBe("HEADER");
    // The CDN shares this HTML between visitors and it names nobody.
    expect(section!.textContent).not.toMatch(/dev\b(?!eloper)/i);
  });

  it.each(["Dev", "someone-else"])(
    "doesn't ask %s, who is signed in",
    async (githubLogin) => {
      mocks.session = { githubLogin };
      await renderPage();
      expect(band()).toBeNull();
    }
  );

  it("counts a new player's rank on their own profile only", async () => {
    const heading = () =>
      screen.queryByRole("heading", { name: "Counting your year" });
    mocks.membership = "new";
    mocks.session = { githubLogin: "someone-else" };
    const { unmount } = await renderPage();
    expect(heading()).toBeNull();
    expect(screen.getByText(/Not ranked yet/)).toBeTruthy();
    unmount();

    mocks.session = { githubLogin: "dev" };
    await renderPage();
    expect(heading()).not.toBeNull();
    expect(screen.getByText(/Counting it now/)).toBeTruthy();
    expect(mocks.studio.mock.lastCall![0]).toMatchObject({
      card: { state: "unranked" },
      counting: true,
    });
    mocks.membership = "out";
  });

  it("links to DevTrack's home page in the same tab", async () => {
    await renderPage();
    const link = screen.getByRole("link", { name: "Powered by DevTrack" });
    expect(link.getAttribute("href")).toBe("/");
    expect(link.getAttribute("target")).toBeNull();
  });
});

describe("profile link previews", () => {
  const imageUrls = async () => {
    const { openGraph, twitter } = await generateMetadata(props());
    return [openGraph?.images, twitter?.images].map((images) =>
      (images as { url: string }[]).map((image) => image.url)
    );
  };

  it("use a member's own card", async () => {
    const card = ["/u/dev/opengraph-image"];
    expect(await imageUrls()).toEqual([card, card]);
  });

  it("show the card its owner made, with its own address", async () => {
    const preview = async (card: string | string[]) => {
      const metadata = await generateMetadata({
        ...props(),
        searchParams: Promise.resolve({ card }),
      });
      const [image] = metadata.openGraph!.images as { url: string }[];
      expect(metadata.twitter!.images).toEqual([image]);
      // Search engines keep one page, whatever card it is shared with.
      expect(metadata.alternates!.canonical).toBe("/u/dev");
      return [metadata.openGraph!.url, image.url];
    };
    expect(await preview("wide-rocket-pink-score.prs")).toEqual([
      "/u/dev?card=wide-rocket-pink-score.prs",
      "/api/badge/card/dev/wide-rocket-pink-score.prs",
    ]);
    // Previews are always in the link shape.
    expect((await preview("square-arcade-cyan-score"))[1]).toBe(
      "/api/badge/card/dev/wide-arcade-cyan-score"
    );
    for (const wrong of ["nonsense", "wide-rocket-pink-prs.score", ["a", "b"]])
      expect(await preview(wrong)).toEqual([
        "/u/dev",
        "/u/dev/opengraph-image",
      ]);
  });

  it("use the card address for people who haven't joined too", async () => {
    mocks.lookup = {
      kind: "guest",
      profile: {
        login: "Dev",
        yearContributions: 10,
        streak: { current: 0, longest: 2 },
        lifetime: { commits: 0, prs: 0, reviews: 0 },
        followers: 0,
        topRepos: [],
        topLanguages: [],
      },
    };
    const card = ["/u/dev/opengraph-image"];
    expect(await imageUrls()).toEqual([card, card]);
  });
});
