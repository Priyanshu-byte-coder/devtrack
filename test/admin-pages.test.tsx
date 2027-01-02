import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ComparePage from "@/app/admin/compare/page";
import InsightsPage from "@/app/admin/insights/page";
import JobsPage from "@/app/admin/jobs/page";
import LogPage from "@/app/admin/log/page";
import OverviewPage from "@/app/admin/page";
import PlacesPage from "@/app/admin/places/page";
import PlayerPage from "@/app/admin/players/[id]/page";
import PlayersPage from "@/app/admin/players/page";
import ReviewPage from "@/app/admin/review/page";
import type {
  AdminAction,
  AdminPlayer,
  Insights,
  JobRow,
  Overview,
  PlaceStats,
  PlayerDetail,
} from "@/lib/admin/types";

const data = vi.hoisted(() => ({
  listPlayers: vi.fn(),
  getPlayer: vi.fn(),
  findPlayer: vi.fn(),
  getOverview: vi.fn(),
  listJobs: vi.fn(),
  listActions: vi.fn(),
  listSavedBoards: vi.fn(),
  listPlaces: vi.fn(),
  listPlaceOptions: vi.fn(),
  listViews: vi.fn(),
  getInsights: vi.fn(),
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
  region: "Gujarat",
  city: null,
  college: null,
  college_key: null,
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
  checked: false,
  source: "whatsapp",
  campaign: "woc",
  via_login: "asha",
};
const detail = (more: Partial<PlayerDetail> = {}): PlayerDetail => ({
  ...PLAYER,
  block: null,
  review: null,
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

const PLACE: PlaceStats = {
  key: "nirma",
  name: "Nirma University",
  country: null,
  region: null,
  players: 11,
  listed: 9,
  new_30: 4,
  previous_30: 1,
  average_score: 410,
  top: null,
};

beforeEach(() => {
  data.listPlaces.mockResolvedValue({ total: 0, rows: [] });
  data.listPlaceOptions.mockResolvedValue({
    countries: [],
    regions: [],
    cities: [],
    colleges: [],
  });
  data.listViews.mockResolvedValue([]);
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
      "checked players",
      () => ReviewPage(params({ page: "9", checked: "1" })),
      "/admin/review?checked=1&page=3",
    ],
    [
      "places",
      () => PlacesPage(params({ kind: "city", page: "9" })),
      "/admin/places?kind=city&page=3",
    ],
    [
      "log",
      () => LogPage(params({ action: "hide", page: "9" })),
      "/admin/log?action=hide&page=3",
    ],
  ])("goes to the last page: %s", async (_, page, href) => {
    const list = { total: 101, rows: [], sources: [] };
    data.listPlayers.mockResolvedValue(list);
    data.listActions.mockResolvedValue(list);
    data.listPlaces.mockResolvedValue(list);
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

  it("lets hidden admins be selected, but not listed ones or yourself", async () => {
    const admin = { ...PLAYER, github_id: "901" };
    data.listPlayers.mockResolvedValue({
      total: 4,
      rows: [
        PLAYER,
        { ...admin, id: "u2", login: "listed-admin" },
        { ...admin, id: "u3", login: "hidden-admin", status: "hidden" },
        {
          ...PLAYER,
          id: "u4",
          login: "me",
          github_id: "900",
          status: "hidden",
        },
      ],
      sources: [],
    });
    render(await PlayersPage(params({})));
    expect(
      screen
        .getAllByRole("checkbox", { name: /^Select / })
        .map((box) => box.getAttribute("aria-label"))
    ).toEqual(["Select octo-player", "Select hidden-admin"]);
  });

  it("show the columns asked for, and saved views as tabs", async () => {
    data.listViews.mockResolvedValue([
      {
        id: "v1",
        name: "Gujarat",
        query: "country=IN&region=Gujarat&cols=region,rank&junk=1",
        owner_login: "boss",
        created_at: "2027-01-01T00:00:00Z",
      },
    ]);
    await list(2, { country: "IN", region: "Gujarat", cols: "rank,region" });
    expect(
      screen.getAllByRole("columnheader").map((cell) => cell.textContent)
    ).toEqual(["Player", "Rank", "State"]);
    const tab = screen.getByRole("link", { name: "Gujarat" });
    expect(tab.getAttribute("aria-current")).toBe("page");
    expect(
      screen.getByRole("button", { name: /^Delete this view/ })
    ).toBeTruthy();
    expect(screen.queryByText("Save view")).toBeNull();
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
    const change = () =>
      screen.queryByRole("button", { name: /^(Hide|Restore)/ });
    await openPlayer(detail({ github_id: "901" }));
    expect(screen.getByText("Admins can't be hidden.")).toBeTruthy();
    expect(change()).toBeNull();
    cleanup();
    await openPlayer(detail({ github_id: "901", ...hidden }));
    expect(screen.getByRole("button", { name: /^Restore to/ })).toBeTruthy();
    cleanup();
    await openPlayer(detail({ github_id: "900", ...hidden }));
    expect(change()).toBeNull();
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

it("says when a check has ended", async () => {
  const review = { note: "Known bot", created_at: "2026-12-30T00:00:00Z" };
  await openPlayer(detail({ review, checked: true }));
  expect(screen.getByText(/Checked on 30 Dec 2026/).textContent).toBe(
    "Checked on 30 Dec 2026. Note: Known bot"
  );
  expect(screen.getByRole("button", { name: /^Put back on/ })).toBeTruthy();
  cleanup();
  await openPlayer(detail({ review, checked: false }));
  expect(screen.getByText(/the numbers have changed since/)).toBeTruthy();
  expect(screen.getByRole("button", { name: /^Mark as/ })).toBeTruthy();
});

it("compare keeps all-time and 30-day numbers apart", async () => {
  data.getPlayer.mockResolvedValue(detail());
  render(await ComparePage(params({ ids: "u1" })));
  const value = (row: string) =>
    within(
      screen.getByRole("rowheader", { name: row }).closest("tr")!
    ).getByRole("cell").textContent;
  expect(value("Commits")).toBe("84,000");
  expect(value("Commits, 30 days")).toBe("3,003");
  expect(value("Commits per active day, 30 days")).toBe("143");
  expect(value("Numbers from")).toBe("2 Jan 2027");
});

it("compare adds a player by their exact username", async () => {
  data.getPlayer.mockResolvedValue(detail());
  data.findPlayer.mockResolvedValue({ ...PLAYER, id: "u2", login: "raj" });
  await expect(
    ComparePage(params({ ids: "u1", add: " raj " }))
  ).rejects.toThrow("redirect /admin/compare?ids=u1%2Cu2");
  expect(data.findPlayer).toHaveBeenCalledWith("raj");
  data.findPlayer.mockResolvedValue(null);
  render(await ComparePage(params({ ids: "u1", add: "raj" })));
  expect(screen.getByRole("alert").textContent).toContain("raj");
});

it("insights tell ranked from listed, and how new the boards are", async () => {
  const day = (day: string, listed: number) => ({
    day,
    listed,
    streaking: 1,
    bronze: 0,
    silver: 0,
    gold: 4,
    platinum: 0,
    diamond: 0,
    legend: 0,
  });
  data.getInsights.mockResolvedValue({
    players: 50,
    signups: 0,
    previous_signups: 0,
    growth: ["2026-12-30", "2026-12-31", "2027-01-01"].map((day) => ({
      day,
      signups: 0,
      total: 50,
    })),
    board: [day("2026-12-30", 7), day("2026-12-31", 8)],
    scores: [],
    steps: { public: 20, listed: 30, place: 10, college: 5 },
    countries: [],
    states: [],
    colleges: [],
  } satisfies Insights);
  render(await InsightsPage(params({})));
  expect(screen.getByText(/Only accounts that still exist/)).toBeTruthy();
  expect(screen.getByText("Newest one: 31 Dec 2026")).toBeTruthy();
  expect(
    screen.getByRole("img", { name: "Players in gold, 4 on 31 Dec 2026" })
  ).toBeTruthy();
  expect(
    screen.getByRole("link", { name: /^Listed/ }).getAttribute("href")
  ).toBe("/admin/players?status=listed");
  fireEvent.click(
    screen.getByRole("button", { name: "Show table: The board" })
  );
  expect(screen.getByRole("columnheader", { name: "Ranked" })).toBeTruthy();
});

it("countries can't be sorted by their code", async () => {
  data.listPlaces.mockResolvedValue({
    total: 1,
    rows: [{ ...PLACE, key: "IN", name: "IN", country: "IN" }],
  });
  const header = (name: string) => screen.getByRole("columnheader", { name });
  render(await PlacesPage(params({})));
  expect(within(header("Country")).queryByRole("link")).toBeNull();
  cleanup();
  render(await PlacesPage(params({ kind: "college" })));
  expect(within(header("College")).getByRole("link")).toBeTruthy();
});

it("the players of a city without a state", async () => {
  data.listPlayers.mockResolvedValue({ total: 0, rows: [], sources: [] });
  render(
    await PlayersPage(
      params({ country: "IN", region: "(none)", city: "Surat" })
    )
  );
  expect(
    screen.getByRole("link", { name: "Remove filter No state set" })
  ).toBeTruthy();
  expect(
    screen.getByRole<HTMLSelectElement>("combobox", { name: "State" })
      .selectedOptions[0].textContent
  ).toBe("No state set");
});

it("places are exported like players", async () => {
  data.listPlaces.mockResolvedValue({ total: 1, rows: [PLACE] });
  render(await PlacesPage(params({ kind: "college", page: "1" })));
  expect(
    screen.getByRole("link", { name: "Nirma University" }).getAttribute("href")
  ).toBe("/admin/players?college=nirma");
  const fetched = vi.fn(async () => Response.json({}, { status: 500 }));
  vi.stubGlobal("fetch", fetched);
  fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
  expect(fetched).toHaveBeenCalledWith(
    "/api/admin/export/places?kind=college",
    { method: "GET" }
  );
});

it("insights sum sign-ups per week over a year, and link to players", async () => {
  const insights: Insights = {
    players: 50,
    signups: 9,
    previous_signups: 4,
    growth: Array.from({ length: 8 }, (_, i) => ({
      day: `2026-12-0${i + 1}`,
      signups: i === 0 ? 2 : 1,
      total: 40 + i,
    })),
    board: [],
    scores: [{ from: 900, count: 3 }],
    steps: { public: 20, listed: 30, place: 10, college: 5 },
    countries: [{ key: "IN", name: "IN", players: 30 }],
    states: [],
    colleges: [],
  };
  // The eighth day back is not a week of its own.
  data.getInsights.mockResolvedValue(insights);
  render(await InsightsPage(params({ days: "365", college: "nirma" })));
  expect(data.getInsights).toHaveBeenCalledWith({
    days: 365,
    college: "nirma",
  });
  expect(screen.getByRole("img", { name: "7 sign-ups, 1 weeks" })).toBeTruthy();
  expect(
    screen.getByRole("link", { name: /^India/ }).getAttribute("href")
  ).toBe("/admin/players?college=nirma&country=IN");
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
    previous_7: 25,
    new_30: 120,
    previous_30: 130,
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
    [40, 25, "+15 vs the previous 7 days"],
    [25, 40, "−15 vs the previous 7 days"],
    [7, 7, "Same as the previous 7 days"],
  ])("compares weeks: %i after %i", async (new_7, previous_7, text) => {
    await open({ new_7, previous_7 });
    expect(
      screen.getByRole("link", { name: /^New in 7 days/ }).textContent
    ).toContain(text);
  });

  it("opens the players of the same 30 days as the chart", async () => {
    data.listPlaces.mockResolvedValue({ total: 1, rows: [PLACE] });
    await open();
    const href = (name: RegExp) =>
      screen.getAllByRole("link", { name }).at(-1)!.getAttribute("href");
    expect(href(/^New in 30 days/)).toBe(
      "/admin/players?joined_from=2026-12-04"
    );
    expect(href(/^Nirma University/)).toBe(
      "/admin/players?joined_from=2026-12-04&college=nirma"
    );
  });

  it("switches sign-ups to the last 24 hours", async () => {
    await open();
    expect(screen.getByRole("img", { name: /^8 sign-ups/ })).toBeTruthy();
    const hours = screen.getByRole("button", { name: "24 hours" });
    fireEvent.click(hours);
    expect(hours.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen.getByRole("img", { name: "2 sign-ups, 1 hours" })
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
