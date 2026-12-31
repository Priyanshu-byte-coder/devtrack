import { isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-intl/server")>()),
  getLocale: vi.fn(async () => "en"),
}));
vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(async () => null),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/supabase", () => ({ getUserByGithubId: vi.fn() }));
vi.mock("@/lib/leaderboard", () => ({ getLeaderboardData: vi.fn() }));
vi.mock("@/lib/public-profile-cache", () => {
  // filterPublicProfileData deletes the streak when the widget is hidden.
  const profile = {
    username: "dev",
    bio: null,
    memberSince: null,
    publicWidgets: ["contributions"],
    contributions: { total: 0 },
    pullRequests: 0,
    publicGists: 0,
    repos: [],
    topLanguages: [],
    achievements: [],
  };
  return {
    getProfileForPage: vi.fn(async () => ({ kind: "member", profile })),
    getPublicProfileForPage: vi.fn(async () => profile),
  };
});
vi.mock("@/lib/gamification/queries", () => ({
  getProgressForLogin: vi.fn(async () => null),
  getScoreHistoryForLogin: vi.fn(async () => []),
}));
vi.mock("@/lib/gamification/live-rank", () => ({
  getRankRow: vi.fn(async () => null),
}));
vi.mock("@/lib/gamification/hall-of-fame", () => ({
  getHallOfFameForLogin: vi.fn(async () => null),
}));

import PublicProfilePage from "@/app/u/[username]/(profile)/page";
import ShareProfileSection from "@/components/ShareProfileSection";

function findShareSection(
  node: ReactNode
): Record<string, unknown> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findShareSection(child);
      if (found) return found;
    }
    return undefined;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  if (node.type === ShareProfileSection) return node.props;
  return findShareSection(node.props.children as ReactNode);
}

describe("profile page with the streak widget hidden", () => {
  it("renders and keeps the streak out of the share section", async () => {
    const page = await PublicProfilePage({
      params: Promise.resolve({ username: "dev" }),
      searchParams: Promise.resolve({}),
    });
    expect(findShareSection(page)?.streak).toBe(0);
  });
});
