import { isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProgressForLogin: vi.fn(),
  getScoreHistoryForLogin: vi.fn(),
  profileOverrides: {} as Record<string, unknown>,
  locale: "en" as "en" | "es" | "hi" | "pt-BR",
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
    getProfileForPage: vi.fn(async () => ({
      kind: "member",
      profile: { ...profile, ...mocks.profileOverrides },
    })),
    getPublicProfileForPage: vi.fn(async () => ({
      ...profile,
      ...mocks.profileOverrides,
    })),
  };
});
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const messages = {
    en: (await import("../messages/en.json")).default,
    es: (await import("../messages/es.json")).default,
    hi: (await import("../messages/hi.json")).default,
    "pt-BR": (await import("../messages/pt-BR.json")).default,
  };
  return {
    getTranslations: async (namespace: "publicProfile") =>
      createTranslator({
        locale: mocks.locale,
        messages: messages[mocks.locale],
        namespace,
      }),
  };
});
vi.mock("@/lib/gamification/queries", () => ({
  getProgressForLogin: mocks.getProgressForLogin,
  getScoreHistoryForLogin: mocks.getScoreHistoryForLogin,
}));
vi.mock("@/lib/gamification/live-rank", () => ({
  getRankRow: vi.fn(async () => null),
}));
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
  mocks.profileOverrides = {};
  mocks.locale = "en";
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

function languageWarning(node: ReactNode): string | null | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const warning = languageWarning(child);
      if (warning !== undefined) return warning;
    }
    return undefined;
  }
  if (
    !isValidElement<{ children?: ReactNode; sampleWarning?: string | null }>(
      node
    )
  ) {
    return undefined;
  }
  if (
    typeof node.type === "function" &&
    node.type.name === "PublicLanguageBreakdown"
  ) {
    return node.props.sampleWarning;
  }
  return languageWarning(node.props.children);
}

describe("public profile language coverage", () => {
  it("shows the sample size when the REST language data is incomplete", async () => {
    mocks.profileOverrides = {
      publicWidgets: ["languages"],
      topLanguages: [{ name: "Go", count: 2, percentage: 100 }],
      topLanguagesSampleSize: 2,
    };
    expect(languageWarning(await renderPage())).toBe(
      "Incomplete language breakdown. Based on 2 repositories with a detected language."
    );
  });

  it("shows the incomplete warning even if no inspected repository has a language", async () => {
    mocks.profileOverrides = {
      publicWidgets: ["languages"],
      topLanguages: [],
      topLanguagesSampleSize: 0,
    };
    expect(languageWarning(await renderPage())).toBe(
      "Incomplete language breakdown. Based on 0 repositories with a detected language."
    );
  });

  it.each([
    [
      "en",
      "Incomplete language breakdown. Based on 1 repository with a detected language.",
      "Incomplete language breakdown. Based on 2 repositories with a detected language.",
    ],
    [
      "es",
      "Desglose de lenguajes incompleto. Se basa en 1 repositorio con un lenguaje detectado.",
      "Desglose de lenguajes incompleto. Se basa en 2 repositorios con un lenguaje detectado.",
    ],
    [
      "hi",
      "भाषाओं का विवरण अधूरा है। पहचानी गई भाषाओं वाली 1 रिपॉजिटरी पर आधारित।",
      "भाषाओं का विवरण अधूरा है। पहचानी गई भाषाओं वाली 2 रिपॉजिटरी पर आधारित।",
    ],
    [
      "pt-BR",
      "Distribuição de linguagens incompleta. Baseada em 1 repositório com uma linguagem detectada.",
      "Distribuição de linguagens incompleta. Baseada em 2 repositórios com uma linguagem detectada.",
    ],
  ] as const)(
    "renders the localized singular and plural warnings in %s",
    async (locale, singular, plural) => {
      mocks.locale = locale;
      for (const [count, expected] of [
        [1, singular],
        [2, plural],
      ] as const) {
        mocks.profileOverrides = {
          publicWidgets: ["languages"],
          topLanguages: [{ name: "Go", count, percentage: 100 }],
          topLanguagesSampleSize: count,
        };
        expect(languageWarning(await renderPage())).toBe(expected);
      }
    }
  );

  it("does not display a sample warning for complete results", async () => {
    mocks.profileOverrides = {
      publicWidgets: ["languages"],
      topLanguages: [{ name: "Go", count: 2, percentage: 100 }],
    };
    expect(languageWarning(await renderPage())).toBeNull();
  });

  it("does not expose the sample size when the languages widget is hidden", async () => {
    mocks.profileOverrides = {
      publicWidgets: [],
      topLanguages: [{ name: "Go", count: 2, percentage: 100 }],
      topLanguagesSampleSize: 2,
    };
    expect(languageWarning(await renderPage())).toBeUndefined();
  });
});
