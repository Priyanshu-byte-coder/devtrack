/**
 * A member who has the leaderboard turned on but isn't on the saved board yet
 * (they just signed up) must not be told to "join the leaderboard": their
 * settings are already on. They see that their rank is on its way instead.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  settings: null as {
    is_public: boolean;
    leaderboard_opt_in: boolean;
    public_since?: string;
  } | null,
  settingsError: null as unknown,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/lib/supabase", () => ({
  getUserByGithubId: vi.fn(async () => ({ id: "u-new" })),
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          limit: () => ({
            maybeSingle: async () => {
              if (mocks.settingsError) throw mocks.settingsError;
              return { data: mocks.settings, error: null };
            },
          }),
        }),
      }),
    }),
  },
}));
vi.mock("@/lib/leaderboard", () => {
  const someoneElse = {
    id: "u-other",
    rank: 1,
    username: "other",
    avatarUrl: "",
    profileUrl: "/u/other",
    streak: 4,
    commits: 30,
    prs: 3,
    score: 100,
    isSponsor: false,
    scoreV2: 640,
    tier: "gold",
  };
  return {
    getLeaderboardData: vi.fn(async () => ({
      leaders: {
        streak: [someoneElse],
        commits: [someoneElse],
        prs: [someoneElse],
      },
    })),
  };
});
vi.mock("@/lib/gamification/queries", () => ({
  getProgressForUser: vi.fn(async () => null),
  getBaselineRanks: vi.fn(async () => ({ ranks: {}, date: null })),
}));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const messages = (await import("../messages/en.json")).default;
  return {
    getLocale: async () => "en",
    getTranslations: async (namespace: "dashboard") =>
      createTranslator({ locale: "en", messages, namespace }),
  };
});
vi.mock("@/components/Link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import RankCard from "@/components/gamification/RankCard";

const renderCard = async () => render(await RankCard({ githubId: "42" }));

afterEach(() => {
  cleanup();
  mocks.settings = null;
  mocks.settingsError = null;
});

describe("RankCard for a member not on the saved board", () => {
  it("says their rank is on its way when the leaderboard is already on", async () => {
    mocks.settings = {
      is_public: true,
      leaderboard_opt_in: true,
      public_since: new Date().toISOString(),
    };

    await renderCard();

    expect(
      screen.getByRole("heading", { name: "Counting your year" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Join the leaderboard" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "See who's on it" })
    ).toBeInTheDocument();
  });

  it("does not promise a rank in seconds to someone who joined long ago", async () => {
    mocks.settings = {
      is_public: true,
      leaderboard_opt_in: true,
      public_since: "2026-01-01T00:00:00.000Z",
    };

    await renderCard();

    expect(
      screen.getByRole("heading", { name: "Your rank isn't ready yet" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Check again" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Join the leaderboard" })
    ).not.toBeInTheDocument();
  });

  it.each([
    ["has opted out", { is_public: true, leaderboard_opt_in: false }],
    ["has a private profile", { is_public: false, leaderboard_opt_in: true }],
  ])("invites a member who %s to join", async (_label, settings) => {
    mocks.settings = settings;

    await renderCard();

    expect(
      screen.getByRole("heading", { name: "You're not on the leaderboard yet" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Join the leaderboard" })
    ).toHaveAttribute("href", "/claim");
  });

  it("falls back to the invitation when the settings can't be read", async () => {
    mocks.settingsError = new Error("db down");

    await renderCard();

    expect(
      screen.getByRole("link", { name: "Join the leaderboard" })
    ).toBeInTheDocument();
  });
});
