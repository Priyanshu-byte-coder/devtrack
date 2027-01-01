import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";

type Result = { data?: unknown; error: unknown };

const mocks = vi.hoisted(() => ({
  /** Results per table, handed out in call order. */
  results: {} as Record<string, Result[]>,
  /** Values unstable_cache has kept, by key. */
  cache: new Map<string, unknown>(),
}));

vi.mock("server-only", () => ({}));
// Like Next: a resolved value is kept, a rejection is not.
vi.mock("next/cache", () => ({
  unstable_cache:
    (fn: () => Promise<unknown>, keyParts: string[]) => async () => {
      const key = keyParts.join("|");
      if (mocks.cache.has(key)) return mocks.cache.get(key);
      const value = await fn();
      mocks.cache.set(key, value);
      return value;
    },
}));
vi.mock("@/lib/supabase-admin", () => {
  // Every builder method chains; awaiting the chain gives the next queued
  // result for that table.
  const from = (table: string) => {
    const next = () => {
      const queued = mocks.results[table]?.shift();
      if (!queued) throw new Error(`unexpected read of ${table}`);
      return Promise.resolve(queued);
    };
    const query: Record<string, unknown> = {};
    for (const m of ["select", "in", "eq", "lt", "order", "limit"]) {
      query[m] = () => query;
    }
    query.then = (
      resolve: (value: Result) => unknown,
      reject: (reason: unknown) => unknown
    ) => next().then(resolve, reject);
    return query;
  };
  return { isSupabaseAdminAvailable: true, supabaseAdmin: { from } };
});
vi.mock("@/lib/supabase", () => ({
  getUserByGithubId: vi.fn(async () => ({ id: "u1" })),
}));
vi.mock("@/lib/leaderboard", () => {
  const me = {
    id: "u1",
    rank: 1,
    username: "dev",
    avatarUrl: "",
    profileUrl: "/u/dev",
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
      leaders: { streak: [me], commits: [me], prs: [me] },
    })),
  };
});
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
import {
  getProgressByUserIds,
  getProgressForUser,
} from "@/lib/gamification/queries";
import { levelFromXp } from "@/lib/gamification/scoring";

const DB_ERROR = {
  code: "57014",
  message: "canceling statement due to statement timeout",
};

const PROGRESS_ROW = {
  user_id: "u1",
  xp: 5000,
  level: 18,
  tier: "gold",
  best_tier: "gold",
  best_rank: 1,
};

/** No earlier snapshot, so the card shows no rank movement. */
const NO_BASELINE = { data: [], error: null };

const renderCard = async () =>
  render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      {await RankCard({ githubId: "42" })}
    </NextIntlClientProvider>
  );

beforeEach(() => {
  mocks.results = {};
  mocks.cache.clear();
  // jsdom has no IntersectionObserver; the card's count-ups and XP bar
  // only use it to start their animations.
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("getProgressByUserIds when the read fails", () => {
  it("throws instead of returning an empty map", async () => {
    mocks.results.user_progress = [{ data: null, error: DB_ERROR }];
    await expect(getProgressByUserIds(["u1"])).rejects.toBe(DB_ERROR);
  });

  it("returns the progress on the next call instead of a cached empty map", async () => {
    mocks.results.user_progress = [
      { data: null, error: DB_ERROR },
      { data: [PROGRESS_ROW], error: null },
    ];

    await getProgressByUserIds(["u1"]).catch(() => ({}));

    await expect(getProgressByUserIds(["u1"])).resolves.toMatchObject({
      u1: { xp: 5000, level: 18 },
    });
  });

  it("makes getProgressForUser throw too", async () => {
    mocks.results.user_progress = [{ data: null, error: DB_ERROR }];
    await expect(getProgressForUser("u1")).rejects.toBe(DB_ERROR);
  });

  it("still returns null for someone with no progress row", async () => {
    mocks.results.user_progress = [{ data: [], error: null }];
    await expect(getProgressForUser("u1")).resolves.toBeNull();
  });
});

describe("RankCard when the progress read fails", () => {
  it("still shows the rank, without XP, for that request", async () => {
    mocks.results.user_progress = [{ data: null, error: DB_ERROR }];
    mocks.results.leaderboard_snapshots = [NO_BASELINE];

    await renderCard();

    expect(screen.getByText("of 1 on the board")).toBeInTheDocument();
    expect(
      screen.getByText("XP appears after the next daily update.")
    ).toBeInTheDocument();
  });

  it("shows the XP bar on the next load", async () => {
    mocks.results.user_progress = [
      { data: null, error: DB_ERROR },
      { data: [PROGRESS_ROW], error: null },
    ];
    mocks.results.leaderboard_snapshots = [NO_BASELINE];

    await renderCard();
    cleanup();
    await renderCard();

    expect(
      screen.getByRole("progressbar", {
        name: `Level ${levelFromXp(PROGRESS_ROW.xp).level} progress`,
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByText("XP appears after the next daily update.")
    ).not.toBeInTheDocument();
  });
});
