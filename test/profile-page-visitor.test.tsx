import type { ReactElement } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: null as { githubLogin: string } | null,
  lookup: null as unknown,
  sharedStreak: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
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
vi.mock("@/lib/supabase", () => ({ getUserByGithubId: vi.fn() }));
vi.mock("@/lib/leaderboard", () => ({ getLeaderboardData: vi.fn() }));
vi.mock("@/lib/public-profile-cache", () => ({
  getProfileForPage: async () => mocks.lookup,
  getPublicProfileForPage: async () =>
    (mocks.lookup as { profile: unknown }).profile,
}));
vi.mock("@/lib/gamification/queries", () => ({
  getProgressForLogin: async () => null,
  getScoreHistoryForLogin: async () => null,
}));
vi.mock("@/lib/gamification/live-rank", () => ({
  getRankRow: async () => null,
}));
vi.mock("@/lib/gamification/hall-of-fame", () => ({
  getHallOfFameForLogin: async () => null,
}));
vi.mock("@/components/profile/YearWheel", () => ({ default: () => null }));
vi.mock("@/components/GitHubAchievements", () => ({ default: () => null }));
vi.mock("@/components/BadgeSection", () => ({ default: () => null }));
vi.mock("@/components/ShareProfileSection", () => ({
  default: ({ streak }: { streak: number }) => {
    mocks.sharedStreak(streak);
    return null;
  },
}));

import PublicProfilePage, {
  generateMetadata,
} from "@/app/u/[username]/(profile)/page";

/** What the profile cache returns for a member who hides every widget. */
const HIDDEN_PROFILE = {
  username: "Dev",
  bio: null,
  memberSince: null,
  publicWidgets: [],
  publicGists: 0,
  repos: [],
  achievements: [],
};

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
});
afterEach(cleanup);

describe("profile page", () => {
  it("works for a member who hides every widget", async () => {
    await renderPage();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("@Dev");
    expect(screen.queryByText("Day streak")).toBeNull();
    expect(mocks.sharedStreak).toHaveBeenCalledWith(0);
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
