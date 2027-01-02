import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import JobsPage from "@/app/admin/jobs/page";
import LogPage from "@/app/admin/log/page";
import OverviewPage from "@/app/admin/page";
import PlayerPage from "@/app/admin/players/[id]/page";
import PlayersPage from "@/app/admin/players/page";
import ReviewPage from "@/app/admin/review/page";
import type {
  AdminAction,
  AdminPlayer,
  JobRow,
  Overview,
  PlayerDetail,
} from "@/lib/admin/types";

const data = vi.hoisted(() => ({
  listPlayers: vi.fn(),
  getPlayer: vi.fn(),
  getOverview: vi.fn(),
  listJobs: vi.fn(),
  listActions: vi.fn(),
  listSavedBoards: vi.fn(),
  EXPORT_LIMIT: 5000,
}));
vi.mock("@/lib/admin/data", () => data);
vi.mock("@/lib/admin/require-admin", () => ({
  requireAdminPage: async () => ({ githubId: "900", login: "boss" }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push() {}, replace() {}, refresh() {} }),
  redirect: (href: string) => {
    throw new Error(`redirect ${href}`);
  },
  notFound: () => {
    throw new Error("not found");
  },
}));

const PLAYER: AdminPlayer = {
  id: "u1",
  github_id: "1",
  login: "octo-player",
  joined_at: "2026-12-20T10:00:00+00:00",
  country: "IN",
  is_sponsor: false,
  has_email: true,
  is_public: true,
  status: "listed",
  rank: 12,
  score: 700,
  tier: "gold",
  streak: 9,
  commits: 84_000,
  prs: 1_500,
  reviews: 222,
  active_days: 310,
  repos: 41,
  stats_on: "2027-01-02",
  level: 8,
  xp: 5_100,
  commits_30d: 3_003,
  prs_30d: 77,
  reviews_30d: 5,
  active_days_30d: 21,
  commits_per_day: 143,
  flags: ["commit_rate"],
  source: "whatsapp",
  campaign: "woc",
  via_login: "asha",
};
const detail = (more: Partial<PlayerDetail> = {}): PlayerDetail => ({
  ...PLAYER,
  block: null,
  history: [],
  actions: [],
  ...more,
});

const params = (values: Record<string, string>) => ({
  searchParams: Promise.resolve(values),
});
const openPlayer = async (player: PlayerDetail) => {
  data.getPlayer.mockResolvedValue(player);
  render(await PlayerPage({ params: Promise.resolve({ id: player.id }) }));
};
/** The value next to a label in a <dl>. */
const fact = (label: string, within_: HTMLElement = document.body) =>
  within(within_).getByText(label, { selector: "dt" }).nextElementSibling
    ?.textContent;

beforeEach(() => {
  vi.stubEnv("ADMIN_GITHUB_IDS", "900,901");
  // For Recharts; jsdom has none.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("a page past the last one", () => {
  it.each([
    [
      "players",
      () => PlayersPage(params({ status: "listed", page: "9" })),
      "/admin/players?status=listed&page=3",
    ],
    ["review", () => ReviewPage(params({ page: "9" })), "/admin/review?page=3"],
    [
      "log",
      () => LogPage(params({ action: "hide", page: "9" })),
      "/admin/log?action=hide&page=3",
    ],
  ])("goes to the last page: %s", async (_, page, href) => {
    const list = { total: 101, rows: [], countries: [], sources: [] };
    data.listPlayers.mockResolvedValue(list);
    data.listActions.mockResolvedValue(list);
    await expect(page()).rejects.toThrow(`redirect ${href}`);
  });

  it("is not confused with an empty list", async () => {
    data.listPlayers.mockResolvedValue({ total: 0, rows: [] });
    render(await ReviewPage(params({})));
    expect(screen.getByText("Nothing to review.")).toBeTruthy();
  });
});

describe("players", () => {
  const list = async (total: number, filters = {}) => {
    data.listPlayers.mockResolvedValue({
      total,
      rows: [PLAYER, { ...PLAYER, id: "u2", login: "ben", source: null }],
      countries: ["IN"],
      sources: ["whatsapp"],
    });
    render(await PlayersPage(params(filters)));
  };

  it("filter by source and show it", async () => {
    await list(2, { source: "whatsapp" });
    expect(data.listPlayers).toHaveBeenCalledWith(
      expect.objectContaining({ source: "whatsapp" })
    );
    expect(
      screen.getByRole("link", { name: "Remove filter Source: whatsapp" })
    ).toBeTruthy();
    const source = (name: RegExp) =>
      screen.getByRole("row", { name }).querySelector('[data-label="Source"]')
        ?.textContent;
    expect(source(/octo-player/)).toBe("whatsapp");
    expect(source(/ben/)).toBe("–");
  });

  it("say when the CSV won't have everyone", async () => {
    await list(5001);
    expect(screen.getByText(/The CSV stops at 5,000/)).toBeTruthy();
    cleanup();
    await list(5000);
    expect(screen.queryByText(/The CSV stops/)).toBeNull();
  });
});

describe("one player", () => {
  it("shows the last 30 days, which the flags are about, apart", async () => {
    await openPlayer(detail());
    const group = (name: string) =>
      screen.getByRole("heading", { name }).parentElement!;
    expect(fact("Commits", group("Last 30 days"))).toBe("3,003");
    expect(fact("Active days", group("Last 30 days"))).toBe("21");
    expect(fact("Commits / active day", group("Last 30 days"))).toBe("143");
    expect(fact("Pull requests", group("Last 30 days"))).toBe("77");
    expect(fact("Reviews", group("Last 30 days"))).toBe("5");
    expect(fact("Commits", group("All time"))).toBe("84,000");
    expect(fact("Pull requests", group("All time"))).toBe("1,500");
  });

  it("shows where they came from", async () => {
    await openPlayer(detail());
    expect(fact("Came from")).toBe("whatsapp");
    expect(fact("Campaign")).toBe("woc");
    expect(fact("Through")).toBe("asha");
    cleanup();
    await openPlayer(detail({ source: null, campaign: null, via_login: null }));
    expect(fact("Came from")).toBe("Unknown");
    expect(screen.queryByText("Through")).toBeNull();
  });

  const block = {
    reason: "Fake commits",
    created_at: "2026-12-25T00:00:00+00:00",
    was_opted_in: true,
  };
  const hidden = { status: "hidden" as const, block };

  it("can't hide an admin, but can restore one", async () => {
    await openPlayer(detail({ github_id: "901" }));
    expect(screen.getByText("Admins can't be hidden.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    await openPlayer(detail({ github_id: "901", ...hidden }));
    expect(screen.getByRole("button", { name: /^Restore to/ })).toBeTruthy();
    cleanup();
    await openPlayer(detail({ github_id: "900", ...hidden }));
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/You can't restore yourself/)).toBeTruthy();
  });

  it("explains a block that is older than the account", async () => {
    await openPlayer(detail(hidden));
    expect(screen.queryByText(/signed up again/)).toBeNull();
    expect(screen.queryByText(/won't list them/)).toBeNull();
    cleanup();
    await openPlayer(
      detail({
        ...hidden,
        block: {
          ...block,
          created_at: "2026-12-01T00:00:00+00:00",
          was_opted_in: false,
        },
      })
    );
    expect(screen.getByText(/signed up again/)).toBeTruthy();
    expect(screen.getByText(/won't list them/)).toBeTruthy();
  });
});

it("review shows the numbers the flags come from", async () => {
  data.listPlayers.mockResolvedValue({ total: 1, rows: [PLAYER] });
  render(await ReviewPage(params({})));
  expect(fact("Commits")).toBe("3,003");
  expect(fact("Active days")).toBe("21");
  expect(fact("PRs")).toBe("77");
  expect(fact("Reviews")).toBe("5");
  expect(fact("All-time commits")).toBe("84,000");
});

it("the log names link actions and shows the year", async () => {
  const action: AdminAction = {
    id: "a1",
    actor_id: "900",
    actor_login: "boss",
    action: "link_create",
    target_id: null,
    target_github_id: null,
    target_login: null,
    reason: "/go/woc-group to /wrapped",
    created_at: "2026-12-31T23:05:00+00:00",
  };
  data.listActions.mockResolvedValue({ total: 1, rows: [action] });
  render(await LogPage(params({ action: "link_create" })));
  expect(data.listActions).toHaveBeenCalledWith(1, 50, "link_create");
  const row = screen.getByRole("row", { name: /go\/woc-group/ });
  expect(row.textContent).toContain("Created a link");
  expect(row.textContent).toContain("31 Dec 2026, 23:05 UTC");
});

describe("overview", () => {
  const overview = (more: Partial<Overview> = {}): Overview => ({
    players: 623,
    new_7: 40,
    prev_7: 25,
    new_30: 120,
    listed: 600,
    hidden: 2,
    flagged: 0,
    tiers: {},
    signups: [
      { day: "2026-12-04", count: 3 },
      { day: "2027-01-02", count: 5 },
    ],
    signups_24h: [{ hour: "2027-01-02T09:00:00+00:00", count: 2 }],
    ...more,
  });
  const fresh = (name: string, more: Partial<JobRow> = {}): JobRow => ({
    name,
    updated_at: new Date().toISOString(),
    succeeded_at: new Date().toISOString(),
    saved_on: null,
    running: false,
    unfinished: false,
    stopped: false,
    ...more,
  });
  const healthy = [
    "leaderboard-refresh",
    "gamification",
    "goals-sync",
    "open-source",
    "weekly-webhooks",
  ].map((name) => fresh(name));
  const open = async (more?: Partial<Overview>, jobs = healthy) => {
    data.getOverview.mockResolvedValue(overview(more));
    data.listJobs.mockResolvedValue(jobs);
    render(await OverviewPage());
  };

  it.each([
    [40, 25, "15 more than the 7 days before"],
    [25, 40, "15 fewer than the 7 days before"],
    [7, 7, "Same as the 7 days before"],
  ])("compares weeks: %i after %i", async (new_7, prev_7, text) => {
    await open({ new_7, prev_7 });
    expect(
      screen.getByRole("link", { name: /^New in 7 days/ }).textContent
    ).toContain(text);
  });

  it("opens the players of the same 30 days as the chart", async () => {
    await open();
    expect(
      screen.getByRole("link", { name: /^New in 30 days/ }).getAttribute("href")
    ).toBe("/admin/players?joined_from=2026-12-04");
  });

  it("switches sign-ups to the last 24 hours", async () => {
    await open();
    expect(screen.getByRole("img", { name: /^8 sign-ups/ })).toBeTruthy();
    const hours = screen.getByRole("button", { name: "24 hours" });
    fireEvent.click(hours);
    expect(hours.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen.getByRole("img", { name: "2 sign-ups in the last 24 hours" })
    ).toBeTruthy();
  });

  it("reports a job that crashed, and not one that carries on", async () => {
    await open(
      {},
      healthy.map((job) =>
        job.name === "gamification"
          ? { ...job, stopped: true }
          : job.name === "open-source"
            ? { ...job, unfinished: true }
            : job
      )
    );
    expect(screen.getByText("Ranks and XP: failed.")).toBeTruthy();
    expect(screen.queryByText(/Open source:/)).toBeNull();
    cleanup();
    await open();
    expect(screen.getByText(/no late or failed jobs/)).toBeTruthy();
  });

  it("the jobs page tells a last run from a last success", async () => {
    data.listSavedBoards.mockResolvedValue([]);
    data.listJobs.mockResolvedValue([
      fresh("goals-sync", {
        succeeded_at: new Date(Date.now() - 5 * 3_600_000).toISOString(),
      }),
      fresh("gamification", { succeeded_at: null, saved_on: "2027-01-02" }),
    ]);
    render(await JobsPage());
    const cell = (job: RegExp, label: string) =>
      screen
        .getByRole("row", { name: job })
        .querySelector(`[data-label="${label}"]`)?.textContent;
    expect(cell(/^Goals sync/, "Last run")).toBe("just now");
    expect(cell(/^Goals sync/, "Last finished")).toBe("5 h ago");
    expect(cell(/^Ranks and XP/, "Last finished")).toBe("Not recorded yet");
    expect(screen.getByText(/last saved on 2 Jan 2027/)).toBeTruthy();
  });
});
