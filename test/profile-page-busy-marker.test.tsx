import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProgressForLogin: vi.fn(),
  getScoreHistoryForLogin: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(async () => null),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/supabase", () => ({ getUserByGithubId: vi.fn() }));
vi.mock("@/lib/leaderboard", () => ({ getLeaderboardData: vi.fn() }));
vi.mock("@/lib/public-profile-cache", () => {
  const profile = {
    username: "dev",
    bio: null,
    memberSince: null,
    publicWidgets: [],
    streak: { current: 0 },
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
  getProgressForLogin: mocks.getProgressForLogin,
  getScoreHistoryForLogin: mocks.getScoreHistoryForLogin,
}));
vi.mock("@/lib/gamification/live-rank", () => ({
  getNeighbours: vi.fn(async () => null),
  getRankRow: vi.fn(async () => null),
}));
vi.mock("@/components/city/fonts", () => ({ cityFonts: "" }));
vi.mock("@/lib/gamification/hall-of-fame", () => ({
  getHallOfFameForLogin: vi.fn(async () => null),
}));

import PublicProfilePage from "@/app/u/[username]/(profile)/page";

const DB_ERROR = { code: "57014", message: "statement timeout" };

/** True when any element in the tree carries the page cache's busy marker. */
function hasBusyMarker(node: ReactNode): boolean {
  if (Array.isArray(node)) return node.some(hasBusyMarker);
  if (!isValidElement<Record<string, unknown>>(node)) return false;
  if ("data-github-busy" in node.props) return true;
  return hasBusyMarker(node.props.children as ReactNode);
}

const renderPage = () =>
  PublicProfilePage({
    params: Promise.resolve({ username: "dev" }),
    searchParams: Promise.resolve({}),
  });

beforeEach(() => {
  mocks.getProgressForLogin.mockResolvedValue({ level: 18, tier: "gold" });
  mocks.getScoreHistoryForLogin.mockResolvedValue([]);
});

describe("profile page cache marker", () => {
  it("has no busy marker when every section loads", async () => {
    expect(hasBusyMarker(await renderPage())).toBe(false);
  });

  it("marks the page busy when the progress read fails", async () => {
    mocks.getProgressForLogin.mockRejectedValue(DB_ERROR);
    expect(hasBusyMarker(await renderPage())).toBe(true);
  });

  it("marks the page busy when the score history read fails", async () => {
    mocks.getScoreHistoryForLogin.mockRejectedValue(DB_ERROR);
    expect(hasBusyMarker(await renderPage())).toBe(true);
  });

  it("has no busy marker for a member without progress or history", async () => {
    mocks.getProgressForLogin.mockResolvedValue(null);
    mocks.getScoreHistoryForLogin.mockResolvedValue(null);
    expect(hasBusyMarker(await renderPage())).toBe(false);
  });
});
