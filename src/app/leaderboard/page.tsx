import type { Metadata } from "next";
import { parseLeaderboardLanguage } from "@/lib/leaderboard-languages";
import Link from "@/components/Link";
import { Suspense } from "react";
import LeaderboardFilters from "@/components/leaderboard/LeaderboardFilters";
import LeaderboardSkeleton from "@/app/leaderboard/LeaderboardSkeleton";
import BoardBusy from "@/components/leaderboard/BoardBusy";
import Podium, {
  type PodiumPlace,
} from "@/components/leaderboard/podium/Podium";
import {
  BANDS,
  face,
  gapAhead,
  toPerson,
  type Crowd,
} from "@/components/leaderboard/people";
import css from "@/components/leaderboard/board.module.css";
import { getFollowing } from "@/lib/github-following";
import SponsorSlot from "@/components/sponsor/SponsorSlot";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import {
  getLeaderboardData,
  filterLeaderboardByLanguage,
  type LeaderboardEntry,
  type LeaderboardPayload,
} from "@/lib/leaderboard";
import {
  biggestClimbers,
  rankEntriesByScoreV2,
  rankMovement,
} from "@/lib/gamification/ranking";
import {
  getBaselineRanks,
  getProgressByUserIds,
  type Progress,
} from "@/lib/gamification/queries";
import { JsonLd, leaderboardJsonLd } from "@/lib/seo/json-ld";
import {
  PLACE_SCOPES,
  hasPlaceFilter,
  loadBoardPlaces,
  loadPlacePlayers,
  loadViewerPlace,
  myRanks,
  narrowToPlayers,
  parsePlaceFilter,
  placeFilterKey,
  placeScope,
  rankInPlace,
  viewerGroups,
  type MyRank,
  type PlaceFilter,
  type PlaceRank,
  type PlaceScope as Scope,
  PLACE_KINDS,
  PLACE_MIN_PLAYERS,
  PLACE_TOP_PLAYERS,
  loadPlaceMembers,
  qualifyingPlaces,
  rankPlaces,
  type PlaceKind,
  type PlaceStanding,
} from "@/lib/leaderboard-places";
import { placeLabel } from "@/lib/places";
import {
  PlacePicker,
  PlaceSwitchRow,
  SCOPE_LABELS,
} from "@/components/leaderboard/PlaceScope";
import {
  BoardTabs,
  KindTabs,
  type BoardTab,
  type Crumb,
} from "@/components/leaderboard/BoardNav";
import {
  boardTrail,
  parsePlaceKind,
  scopeTabFilter,
} from "@/lib/leaderboard-nav";
import PlaceRankings, {
  PLACE_KIND_LABELS,
  PlaceStage,
  type YourPlace,
} from "@/components/leaderboard/PlaceRankings";
import BarMenu from "@/components/leaderboard/BarMenu";
import FilterBar from "@/components/leaderboard/FilterBar";
import LeaderboardHeader from "@/components/leaderboard/LeaderboardHeader";
import {
  BoardMessage,
  Climbers,
  FollowingHeader,
  FollowingSignIn,
  JoinPanel,
  StageInvite,
  Totals,
} from "@/components/leaderboard/LeaderboardPanels";
import LeaderboardRows, {
  type LeaderboardTableRow,
} from "@/components/leaderboard/LeaderboardRows";
import YouCard, { type YouChase } from "@/components/leaderboard/YouCard";
import { COLLAPSED_ROWS } from "@/components/leaderboard/bar";
import { LEADERBOARD_LANGUAGES } from "@/lib/leaderboard-languages";
import { pageOpenGraph } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  // "GitHub leaderboard" is what people search for; the tab title leads with it.
  title: "GitHub Leaderboard: Global Developer Rankings",
  description:
    "The global GitHub leaderboard: developers ranked by DevTrack score, coding streak, commits and merged PRs. Filter by language, week, month or all time.",
  // Tab and filter query strings are views of the same page.
  alternates: { canonical: "/leaderboard" },
  openGraph: pageOpenGraph({
    title: "Global developer leaderboard · DevTrack",
    description:
      "Who has the longest streak, the most commits and the most merged PRs on DevTrack?",
    url: "/leaderboard",
  }),
};

type LeaderboardTab = "overall" | "streak" | "commits" | "prs";
type LeaderboardPeriod = "week" | "month" | "all";
type LeaderboardView = "everyone" | "following";
/** Players ranked, or places ranked against each other. */
type LeaderboardBoard = "players" | "places";
/** The board tabs: World, each kind of place board, and the Places ranking. */
type BoardTabId = "world" | PlaceKind | "places";
const DEFAULT_PLACE_KIND: PlaceKind = "college";
type LeaderboardFiltersState = {
  board: LeaderboardBoard;
  /** On the Places board: which kind of place is ranked. */
  by: PlaceKind;
  lang?: string;
  period: LeaderboardPeriod;
  view: LeaderboardView;
  place: PlaceFilter;
  /** A scope tab with no board picked yet: its picker is shown. */
  pick?: Exclude<Scope, "world">;
};

const tabs: Array<{ id: LeaderboardTab; label: string; metric: string }> = [
  { id: "overall", label: "Overall", metric: "score" },
  { id: "streak", label: "Streak", metric: "days" },
  { id: "commits", label: "Commits", metric: "commits" },
  { id: "prs", label: "PRs", metric: "pull requests" },
];

/** How the filter bar names each period. */
const periodLabels: Record<LeaderboardPeriod, string> = {
  week: "This week",
  month: "This month",
  all: "All time",
};

const periods: Record<LeaderboardPeriod, string> = {
  week: "this week",
  month: "this month",
  all: "all time",
};

/** What each tab ranks by, for the sentence under the heading. */
const rankedBy: Record<LeaderboardTab, string> = {
  overall: "DevTrack score",
  streak: "current streak",
  commits: "commits",
  prs: "merged PRs",
};

const fmt = new Intl.NumberFormat("en-US");

/** What the podium chase counts in, per tab. */
const chaseUnit: Record<LeaderboardTab, string> = {
  overall: "points",
  streak: "days",
  commits: "commits",
  prs: "PRs",
};

/**
 * Rows the table renders. The board ranks everyone; past this a signed-in
 * player still sees their own row, after a gap.
 */
const SHOWN_ROWS = 100;

function isLeaderboardPeriod(
  value: string | undefined
): value is LeaderboardPeriod {
  return value === "week" || value === "month" || value === "all";
}

function leaderboardHref(
  tab: LeaderboardTab,
  filters: LeaderboardFiltersState
): string {
  const params = new URLSearchParams({ tab });

  if (filters.lang) {
    params.set("lang", filters.lang);
  }

  if (filters.period !== "all") {
    params.set("period", filters.period);
  }

  if (filters.board === "places") {
    if (filters.by !== DEFAULT_PLACE_KIND) params.set("by", filters.by);
    return `/leaderboard/places?${params.toString()}`;
  }

  if (filters.view === "following") {
    params.set("view", "following");
  }

  if (filters.place.country) params.set("country", filters.place.country);
  if (filters.place.region !== undefined) {
    params.set("region", filters.place.region);
  }
  if (filters.place.city) params.set("city", filters.place.city);
  if (filters.place.college) params.set("college", filters.place.college);
  if (filters.pick && !hasPlaceFilter(filters.place)) {
    params.set("scope", filters.pick);
  }

  return `/leaderboard?${params.toString()}`;
}

/**
 * A board's rows for a tab, in rank order. Overall ranks everyone by score
 * v2. A cached board built before score v2 existed has nothing to rank by, so
 * it falls back to the commits board rather than showing an empty table
 * until the cache refreshes.
 */
function boardRows(
  board: LeaderboardPayload,
  tab: LeaderboardTab
): LeaderboardEntry[] {
  if (tab !== "overall") return board.leaders[tab];
  const overall = rankEntriesByScoreV2(Object.values(board.leaders).flat());
  return overall.length > 0
    ? overall.map((e) => ({ ...e, rank: e.rankV2 }))
    : board.leaders.commits;
}

function getMetricValue(entry: LeaderboardEntry, tab: LeaderboardTab): number {
  if (tab === "overall") return entry.scoreV2 ?? 0;
  if (tab === "streak") return entry.streak;
  if (tab === "commits") return entry.commits;
  return entry.prs;
}

/** Days left in the current monthly season, counting today. */
function seasonDaysLeft(now = new Date()) {
  const last = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)
  ).getUTCDate();
  return last - now.getUTCDate() + 1;
}

/** The tape's text: its parts with room between them, over and over. */
const tapeText = (parts: string[]) => `${parts.join("   ")}   `.toUpperCase();

/** "570 developers". */
const inWords = ({ label, value }: { label: string; value: number }) =>
  `${fmt.format(value)} ${label}`;

type Viewer = { login: string; token?: string } | null;

async function viewerSession(): Promise<Viewer> {
  const session = await getServerSession(authOptions);
  if (typeof session?.githubLogin !== "string") return null;
  return {
    login: session.githubLogin.toLowerCase(),
    token:
      typeof session.accessToken === "string" ? session.accessToken : undefined,
  };
}

type BoardQuery = {
  activeTab: LeaderboardTab;
  filters: LeaderboardFiltersState;
  viewer: Viewer;
  viewerPlace: PlaceFilter | null;
};

/** What a player shows under their name: their college, or else their place. */
async function loadHomes(): Promise<Map<string, string>> {
  return new Map(
    (await loadPlaceMembers()).flatMap((member) => {
      const home =
        member.college ??
        (member.country
          ? placeLabel({
              country: member.country,
              region: member.region ?? undefined,
              city: member.city ?? undefined,
            })
          : null);
      return home ? [[member.github_login.toLowerCase(), home]] : [];
    })
  );
}

/**
 * Everything the open player board shows. The podium and the rows each wait for
 * it on their own, so it is loaded once and passed to both.
 */
async function loadBoard({
  activeTab,
  filters,
  viewer,
  viewerPlace,
}: BoardQuery) {
  const placed = hasPlaceFilter(filters.place);
  const hasFilters =
    Boolean(filters.lang) || filters.period !== "all" || placed;
  const followingView = filters.view === "following";

  let [leaderboard, following, homes] = await Promise.all([
    getLeaderboardData(false, { period: filters.period }),
    viewer
      ? getFollowing(viewer.login, viewer.token)
      : Promise.resolve(new Set<string>()),
    loadHomes(),
  ]);
  if (leaderboard && filters.lang) {
    leaderboard = await filterLeaderboardByLanguage(leaderboard, filters.lang);
  }

  // A region or college board, and where the viewer stands in it: their
  // rank there, or the rank they'd have if they were in it, measured
  // against the whole board in this tab's order.
  let placeRank: PlaceRank | null = null;
  // The viewer's rank on the world board and on each of their own boards.
  const ranks: MyRank[] =
    leaderboard && viewer && !followingView
      ? await myRanks(
          boardRows(leaderboard, activeTab),
          viewer.login,
          viewerPlace
        )
      : [];
  if (leaderboard && placed) {
    const placeLogins = await loadPlacePlayers(filters.place).catch(() => null);
    if (viewer && placeLogins) {
      placeRank = rankInPlace(
        boardRows(leaderboard, activeTab),
        placeLogins,
        viewer.login
      );
    }
    leaderboard = placeLogins
      ? narrowToPlayers(leaderboard, placeLogins)
      : null;
  }

  const activeMeta = tabs.find((tab) => tab.id === activeTab) ?? tabs[0];

  const overall = leaderboard
    ? rankEntriesByScoreV2(Object.values(leaderboard.leaders).flat())
    : [];
  const rows: LeaderboardEntry[] = leaderboard
    ? boardRows(leaderboard, activeTab)
    : [];

  // Movement compares overall ranks with the last daily snapshot. A language
  // filter re-ranks a subset, which isn't comparable to the global snapshot.
  const showMovement =
    activeTab === "overall" && overall.length > 0 && !filters.lang && !placed;
  const isYou = (entry: LeaderboardEntry) =>
    viewer !== null && entry.username.toLowerCase() === viewer.login;
  const isFollowed = (entry: LeaderboardEntry) =>
    following.has(entry.username.toLowerCase());
  // The Following view keeps everyone's global rank, but lists only you and
  // the people you follow on GitHub.
  const listRows = followingView
    ? rows.filter((entry) => isYou(entry) || isFollowed(entry))
    : rows;
  const shown = listRows.slice(0, SHOWN_ROWS);
  const viewerRow = listRows.find(isYou);
  const viewerBelow =
    viewerRow && !shown.includes(viewerRow) ? viewerRow : null;

  const [baseline, progress] = await Promise.all([
    showMovement
      ? getBaselineRanks(filters.period, new Date().toISOString().slice(0, 10))
      : Promise.resolve({ date: null, ranks: {} as Record<string, number> }),
    // A failed read falls back to the level stored on each row.
    getProgressByUserIds(
      (viewerBelow ? [...shown, viewerBelow] : shown).map((r) => r.id)
    ).catch((): Record<string, Progress> => ({})),
  ]);
  const baselineLabel = baseline.date
    ? new Date(`${baseline.date}T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      })
    : undefined;

  // Profile links are lowercased here and in the rows below: profiles live
  // at the lowercase login, and a cached board can still hold the old
  // mixed-case URLs, each a redirect hop for every crawler.
  const topThree: PodiumPlace[] = rows.slice(0, 3).map((entry, index) => ({
    title: BANDS.find((band) => band.key === entry.tier)?.name,
    tint: BANDS.find((band) => band.key === entry.tier)?.color,
    level: `Level ${progress[entry.id]?.level ?? entry.level ?? 1}`,
    name: entry.username,
    href: entry.profileUrl.toLowerCase(),
    faces: [face(entry.avatarUrl, 260)],
    value: fmt.format(getMetricValue(entry, activeTab)),
    unit: chaseUnit[activeTab],
    facts: [
      { id: "overall", label: "Score", value: fmt.format(entry.scoreV2 ?? 0) },
      { id: "commits", label: "Commits", value: fmt.format(entry.commits) },
      { id: "prs", label: "PRs", value: fmt.format(entry.prs) },
      { id: "streak", label: "Streak", value: `${fmt.format(entry.streak)}d` },
    ].filter((fact) => fact.id !== activeTab),
    note: isYou(entry) ? "You" : isFollowed(entry) ? "Following" : undefined,
    // Two with the same value still stand one above the other.
    rank: index + 1,
  }));
  const viewerIndex = rows.findIndex(isYou);
  // Everybody, for finding somebody by name.
  const crowd: Crowd = {
    people: rows.map((entry) =>
      toPerson(
        entry.username,
        entry.avatarUrl,
        getMetricValue(entry, activeTab)
      )
    ),
    unit: chaseUnit[activeTab],
    you: viewerIndex,
  };
  const youChase: YouChase | null =
    viewerIndex === -1
      ? null
      : viewerIndex < 3
        ? { kind: "on-podium" }
        : {
            kind: "chasing",
            value: getMetricValue(rows[viewerIndex], activeTab),
            target: getMetricValue(rows[2], activeTab),
            unit: chaseUnit[activeTab],
            next: {
              username: rows[viewerIndex - 1].username,
              value: getMetricValue(rows[viewerIndex - 1], activeTab),
            },
          };
  const currentKey = placeFilterKey(filters.place);
  // The viewer's rank on the open board. An old or hand-typed link (say
  // country + city without the state) has a different key from the viewer's
  // saved boards, so fall back to their measured standing in this place.
  const myBoardRank =
    ranks.find((rank) => placeFilterKey(rank.filter) === currentKey) ??
    (placeRank?.inPlace
      ? { rank: placeRank.rank, total: placeRank.total }
      : null);
  const listed = followingView ? shown : shown.slice(3);
  const rest = viewerBelow ? [...listed, viewerBelow] : listed;
  // The table opens on the top COLLAPSED_ROWS (podium included); the rest
  // wait behind "Show more", except the viewer's own row.
  const collapseAt = Math.max(
    0,
    COLLAPSED_ROWS - (shown.length - listed.length)
  );
  const hiddenRows = rest.filter(
    (entry, index) => index >= collapseAt && !isYou(entry)
  ).length;
  const climbers =
    showMovement && !followingView
      ? biggestClimbers(rows, baseline.ranks, baseline.date !== null)
      : [];
  const followedOnBoard = followingView
    ? listRows.filter((entry) => !isYou(entry)).length
    : 0;

  const tableRows: LeaderboardTableRow[] = rest.map((entry) => {
    const you = isYou(entry);
    return {
      entry,
      metricValue: getMetricValue(entry, activeTab),
      isYou: you,
      isFollowed: !you && isFollowed(entry),
      isViewerBelow: entry === viewerBelow,
      level: progress[entry.id]?.level ?? entry.level,
      movement: showMovement
        ? rankMovement(
            entry.rank,
            baseline.ranks[entry.id],
            baseline.date !== null
          )
        : undefined,
      place: homes.get(entry.username.toLowerCase()),
      gap: gapAhead(crowd, rows.indexOf(entry)),
    };
  });

  return {
    /** Null when the board, or the players of its place, can't be loaded. */
    generatedAt: leaderboard?.generatedAt ?? null,
    activeTab,
    /** Tells one board from another. */
    id: [
      activeTab,
      filters.period,
      filters.lang,
      filters.view,
      placeFilterKey(filters.place),
    ].join(" "),
    /** What Bit says: the viewer's next step, or an invitation. */
    line:
      viewerIndex > 0
        ? gapAhead(crowd, viewerIndex)
        : viewerIndex === 0
          ? "That's you up there. Don't look down."
          : viewer
            ? undefined
            : "Could this be you?",
    placed: placed ? placeLabel(filters.place) : undefined,
    period: periods[filters.period],
    hasFilters,
    followingView,
    rows,
    topThree,
    crowd,
    totals: [
      { label: "developers", value: rows.length },
      {
        label: "commits",
        value: rows.reduce((sum, entry) => sum + entry.commits, 0),
      },
      {
        label: "pull requests",
        value: rows.reduce((sum, entry) => sum + entry.prs, 0),
      },
    ],
    tableRows,
    shownCount: shown.length,
    listedCount: listRows.length,
    collapseAt,
    hiddenRows,
    climbers,
    baselineLabel,
    followedOnBoard,
    you: {
      avatarUrl: viewerIndex === -1 ? undefined : rows[viewerIndex].avatarUrl,
      rank: myBoardRank
        ? { rank: myBoardRank.rank, total: myBoardRank.total }
        : null,
      ranks,
      chase: myBoardRank ? youChase : null,
      wouldBe:
        placeRank && !placeRank.inPlace
          ? { rank: placeRank.rank, total: placeRank.total }
          : null,
    },
  };
}

type Board = Awaited<ReturnType<typeof loadBoard>>;

/** The top three on their podium. */
async function BoardPodium({
  board: loading,
  season,
  signedIn,
}: {
  board: Promise<Board>;
  /** For the tape: "December season   2 days left". */
  season: string;
  signedIn: boolean;
}) {
  const board = await loading;
  if (board.topThree.length === 0) return <div className={css.empty} />;
  return (
    <Podium
      label="Top three"
      places={board.topThree}
      crowd={board.crowd}
      tape={tapeText([season, ...board.totals.map(inWords)])}
      line={board.line}
    >
      <Totals items={board.totals} />
      {/* Signed in, YouCard shows their rank and the climb to the top. */}
      {!signedIn && <StageInvite place={board.placed} />}
    </Podium>
  );
}

/** In place of a board with nobody on it, or one that didn't load. */
function BoardMissing({
  board: { generatedAt, hasFilters, placed },
}: {
  board: Board;
}) {
  if (!generatedAt)
    return (
      <BoardMessage
        title="The board didn't load"
        action={
          <Link href="/leaderboard" className="nd-btn">
            Try again
          </Link>
        }
      >
        Leaderboard data is temporarily unavailable.
      </BoardMessage>
    );
  return (
    <BoardMessage
      title={
        hasFilters
          ? "No leaderboard results for these filters"
          : "No public profiles yet"
      }
      action={
        hasFilters ? undefined : (
          <Link href="/dashboard/settings" className="nd-btn">
            Go to Settings
          </Link>
        )
      }
    >
      {placed
        ? `Nobody on the board has set ${placed} yet. Add yours in Settings, or clear the filter to view the full leaderboard.`
        : hasFilters
          ? "Try a broader language or time filter, or clear filters to view the full leaderboard."
          : "Be the first to enable yours in Settings."}
    </BoardMessage>
  );
}

/** Everything under the podium. */
async function BoardBody({
  board: loading,
  filters,
  viewer,
  viewerPlace,
}: Omit<BoardQuery, "activeTab"> & { board: Promise<Board> }) {
  const board = await loading;
  const { rows, placed, hasFilters, followingView, activeTab } = board;
  return (
    <>
      {!hasFilters && rows.length > 0 && (
        <JsonLd data={leaderboardJsonLd(rows.slice(0, 50))} />
      )}

      {rows.length === 0 ? (
        <>
          <BoardMissing board={board} />
          <div className={css.side}>
            {!viewer && <JoinPanel />}
            <SponsorSlot />
          </div>
        </>
      ) : (
        <>
          {viewer && !followingView && (
            <YouCard
              {...board.you}
              board={placed ?? "the world"}
              current={filters.place}
              hrefFor={(place) =>
                leaderboardHref(activeTab, {
                  ...filters,
                  place,
                  pick: undefined,
                })
              }
              hasPlace={viewerPlace !== null}
              filtered={Boolean(filters.lang) || filters.period !== "all"}
            />
          )}

          {followingView && <FollowingHeader count={board.followedOnBoard} />}

          <div className={css.columns}>
            {board.climbers.length > 0 && (
              <Climbers climbers={board.climbers} since={board.baselineLabel} />
            )}

            <div className={css.rows}>
              {board.tableRows.length > 0 && (
                <LeaderboardRows
                  rows={board.tableRows}
                  ariaLabel={
                    followingView
                      ? "You and the players you follow"
                      : `Ranks 4 to ${board.shownCount}`
                  }
                  rankedBy={activeTab}
                  best={getMetricValue(rows[0], activeTab)}
                  bands={activeTab === "overall" && !followingView}
                  board={board.id}
                  shownCount={board.shownCount}
                  collapseAt={board.collapseAt}
                  hiddenRows={board.hiddenRows}
                  baselineLabel={board.baselineLabel}
                />
              )}
              <p className={css.foot}>
                <span>
                  {board.listedCount > board.shownCount &&
                    `Top ${fmt.format(board.shownCount)} of ${fmt.format(board.listedCount)} players`}
                </span>
                <span>
                  Updated{" "}
                  {new Date(board.generatedAt ?? 0).toLocaleString("en-US", {
                    timeZone: "UTC",
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  UTC
                </span>
              </p>
            </div>

            {/* Signed in, YouCard already says how to join. */}
            <div className={css.side}>
              {!viewer && <JoinPanel />}
              <SponsorSlot />
            </div>
          </div>
        </>
      )}
    </>
  );
}

/**
 * The Places board: every place of the chosen kind, ranked by its best
 * players' stat on this tab's board (with the period and language filters).
 */
async function loadPlaces({ activeTab, filters, viewerPlace }: BoardQuery) {
  let [leaderboard, members] = await Promise.all([
    getLeaderboardData(false, { period: filters.period }),
    loadPlaceMembers(),
  ]);
  if (leaderboard && filters.lang) {
    leaderboard = await filterLeaderboardByLanguage(leaderboard, filters.lang);
  }
  if (!leaderboard) return null;

  const rows = boardRows(leaderboard, activeTab);
  const value = (entry: LeaderboardEntry) => getMetricValue(entry, activeTab);
  const groups = viewerGroups(viewerPlace);
  const yours: YourPlace[] = [];
  let standings: PlaceStanding[] = [];
  let mine: PlaceStanding | null = null;
  let pending: PlaceStanding | null = null;
  let waiting = 0;
  for (const kind of PLACE_KINDS) {
    const all = rankPlaces(rows, value, members, kind);
    const ranked = qualifyingPlaces(all);
    const ownKey = groups[kind] ? placeFilterKey(groups[kind]) : null;
    const find = (list: PlaceStanding[]) =>
      ownKey
        ? (list.find((standing) => standing.key === ownKey) ?? null)
        : null;
    const own = find(ranked);
    if (own) yours.push({ kind, standing: own, of: ranked.length });
    if (kind === filters.by) {
      standings = ranked;
      mine = own;
      pending = own ? null : find(all);
      waiting = all.length - ranked.length;
    }
  }
  const activeMeta = tabs.find((tab) => tab.id === activeTab) ?? tabs[0];
  return {
    standings,
    mine,
    pending,
    waiting,
    yours,
    metric: { label: activeMeta.label, unit: chaseUnit[activeTab] },
  };
}

type Places = Awaited<ReturnType<typeof loadPlaces>>;

/** Opens a place's own player board, with the same stat and filters. */
const placeBoardHref =
  (activeTab: LeaderboardTab, filters: LeaderboardFiltersState) =>
  (place: PlaceFilter) =>
    leaderboardHref(activeTab, {
      ...filters,
      board: "players",
      view: "everyone",
      place,
      pick: undefined,
    });

async function PlacesPodium({
  places: loading,
  activeTab,
  filters,
  season,
}: Pick<BoardQuery, "activeTab" | "filters"> & {
  places: Promise<Places>;
  season: string;
}) {
  const places = await loading;
  if (!places || places.standings.length < 3)
    return <div className={css.empty} />;
  const totals = [
    {
      label: PLACE_KIND_LABELS[filters.by].many.toLowerCase(),
      value: places.standings.length,
    },
    {
      label: "developers",
      value: places.standings.reduce((sum, s) => sum + s.players, 0),
    },
  ];
  return (
    <PlaceStage
      tape={tapeText([season, ...totals.map(inWords)])}
      kind={filters.by}
      standings={places.standings}
      mine={places.mine}
      unit={places.metric.unit}
      boardHref={placeBoardHref(activeTab, filters)}
    >
      <Totals items={totals} />
    </PlaceStage>
  );
}

async function PlacesBody({
  places: loading,
  activeTab,
  filters,
  viewer,
}: Omit<BoardQuery, "viewerPlace"> & { places: Promise<Places> }) {
  const places = await loading;
  if (!places)
    return (
      <BoardMessage title="The board didn't load">
        Leaderboard data is temporarily unavailable.
      </BoardMessage>
    );
  return (
    <>
      <PlaceRankings
        {...places}
        kind={filters.by}
        signedIn={viewer !== null}
        kindHref={(kind) =>
          leaderboardHref(activeTab, { ...filters, by: kind })
        }
        boardHref={placeBoardHref(activeTab, filters)}
      />
      <SponsorSlot className="mt-8" />
    </>
  );
}

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    lang?: string;
    period?: string;
    view?: string;
    country?: string;
    region?: string;
    city?: string;
    college?: string;
    scope?: string;
    board?: string;
    by?: string;
  }>;
}) {
  const resolvedSearchParams = await searchParams;
  const activeTab = tabs.some((tab) => tab.id === resolvedSearchParams.tab)
    ? (resolvedSearchParams.tab as LeaderboardTab)
    : "overall";
  const period = isLeaderboardPeriod(resolvedSearchParams.period)
    ? resolvedSearchParams.period
    : "all";
  const view: LeaderboardView =
    resolvedSearchParams.view === "following" ? "following" : "everyone";
  const board: LeaderboardBoard =
    resolvedSearchParams.board === "places" ? "places" : "players";
  // "?by=cities" as well as "?by=city": the menu says Cities.
  const by: PlaceKind =
    parsePlaceKind(resolvedSearchParams.by) ?? DEFAULT_PLACE_KIND;
  const filters: LeaderboardFiltersState = {
    board,
    by,
    // Unsupported values are ignored: see parseLeaderboardLanguage.
    lang: parseLeaderboardLanguage(resolvedSearchParams.lang) ?? undefined,
    period,
    view,
    // A bad place link shows the full board rather than an error.
    place:
      parsePlaceFilter({
        country: resolvedSearchParams.country,
        region: resolvedSearchParams.region,
        city: resolvedSearchParams.city,
        college: resolvedSearchParams.college,
      }) ?? {},
  };
  const pickParam = resolvedSearchParams.scope;
  if (
    !hasPlaceFilter(filters.place) &&
    pickParam &&
    pickParam !== "world" &&
    (PLACE_SCOPES as readonly string[]).includes(pickParam)
  ) {
    filters.pick = pickParam as Exclude<Scope, "world">;
  }
  const hrefForPlace = (place: PlaceFilter) =>
    leaderboardHref(activeTab, { ...filters, place, pick: undefined });
  const viewer = await viewerSession();
  const [places, viewerPlace] = await Promise.all([
    loadBoardPlaces(),
    viewer ? loadViewerPlace(viewer.login) : Promise.resolve(null),
  ]);
  const followingView = board === "players" && view === "following";
  const placed =
    board === "players" && !followingView && hasPlaceFilter(filters.place);
  const pick = board === "players" && !followingView ? filters.pick : undefined;
  const openScope = placeScope(filters.place);
  const activeBoard: BoardTabId =
    board === "places"
      ? "places"
      : (pick ?? (placed && openScope !== "world" ? openScope : "world"));
  const ranked = (list: Array<{ count: number }>) =>
    list.filter((place) => place.count >= PLACE_MIN_PLAYERS).length;
  const placeCounts: Record<PlaceKind, number> = {
    country: ranked(places.countries),
    state: ranked(places.regions),
    city: ranked(places.cities),
    college: ranked(places.colleges),
  };
  const daysLeft = seasonDaysLeft();
  const seasonName = new Date().toLocaleDateString("en-US", {
    month: "long",
    timeZone: "UTC",
  });

  // Every board tab keeps the stat, period and language.
  const players: LeaderboardFiltersState = {
    ...filters,
    board: "players",
    view: "everyone",
    place: {},
    pick: undefined,
  };
  const worldHref = leaderboardHref(activeTab, players);
  const playersHref = (place: PlaceFilter) =>
    leaderboardHref(activeTab, { ...players, place });
  // A kind's tab goes up from the open board (Ahmedabad's State tab opens
  // Gujarat), else to the viewer's own board of that kind, else its picker.
  const kindTabHref = (kind: PlaceKind) => {
    const target = scopeTabFilter(
      kind,
      placed ? filters.place : {},
      viewerPlace
    );
    return target
      ? playersHref(target)
      : leaderboardHref(activeTab, { ...players, pick: kind });
  };
  // Top places opens on the kind of board you were on: cities from a city.
  const placesBy: PlaceKind =
    activeBoard === "world" || activeBoard === "places" ? by : activeBoard;
  const boardTabs: BoardTab[] = [
    {
      id: "world",
      label: "World",
      href: worldHref,
      active: activeBoard === "world",
    },
    ...PLACE_KINDS.map((kind) => ({
      id: kind,
      label: SCOPE_LABELS[kind],
      href: kindTabHref(kind),
      active: activeBoard === kind,
    })),
    {
      id: "places",
      label: "Top places",
      href: leaderboardHref(activeTab, {
        ...filters,
        board: "places",
        by: placesBy,
      }),
      active: activeBoard === "places",
    },
  ];

  const activeMeta = tabs.find((tab) => tab.id === activeTab) ?? tabs[0];
  const languageLabel = filters.lang
    ? (LEADERBOARD_LANGUAGES.find((item) => item.value === filters.lang)
        ?.label ?? filters.lang)
    : "All languages";

  // The heading names the open board; the trail above it leads back up.
  const kindNoun = PLACE_KIND_LABELS[by];
  const pickNoun = pick ? SCOPE_LABELS[pick].toLowerCase() : "";
  let crumbs: Crumb[];
  let title: string;
  if (board === "places") {
    crumbs = [{ label: "World", href: worldHref }, { label: "Top places" }];
    title = `Top ${kindNoun.many.toLowerCase()}`;
  } else if (followingView) {
    crumbs = [{ label: "World", href: worldHref }, { label: "Following" }];
    title = "Following";
  } else if (pick) {
    crumbs = [
      { label: "World", href: worldHref },
      { label: `Pick a ${pickNoun}` },
    ];
    title = `Pick a ${pickNoun}`;
  } else if (placed) {
    crumbs = boardTrail(filters.place).map((step) => ({
      label: step.label,
      href: playersHref(step.filter),
    }));
    title = crumbs[crumbs.length - 1].label;
  } else {
    crumbs = [{ label: "World" }];
    title = "Leaderboard";
  }
  // What the board shows, in one sentence: whose players, ranked by what,
  // over which period.
  const how = [
    `ranked by ${board === "places" ? `their best ${PLACE_TOP_PLAYERS} players' ${rankedBy[activeTab]} combined` : rankedBy[activeTab]}`,
    activeTab === "streak" ? null : periods[period],
    filters.lang ? `${languageLabel} only` : null,
  ]
    .filter(Boolean)
    .join(", ");
  const description =
    board === "places"
      ? `${kindNoun.many} ${how}. Open one to see its players.`
      : followingView
        ? "You and the people you follow on GitHub, at their global ranks."
        : pick
          ? `Each ${pickNoun} has its own board of the players who set it in their profile. Choose one.`
          : placed
            ? `Players in ${placeLabel(filters.place)}, ${how}.`
            : `Every public developer on DevTrack, ${how}.`;
  const summary = [
    ...(followingView ? ["Following"] : []),
    activeMeta.label,
    periodLabels[period],
    languageLabel,
  ];

  const query: BoardQuery = {
    activeTab,
    filters: followingView ? { ...filters, place: {} } : filters,
    viewer,
    viewerPlace,
  };
  // The Following view has to know whose circle it is.
  const askWho = followingView && !viewer;
  const playersBoard =
    board === "players" && !pick && !askWho ? loadBoard(query) : null;
  const placesBoard = board === "places" ? loadPlaces(query) : null;
  const dark = <div className={css.waiting} />;
  const seasonText = `${seasonName} season   ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`;

  return (
    <div className={`nd ${css.page}`}>
      {/* The open board stays until the next one is there. */}
      <Suspense fallback={null}>
        <BoardBusy />
      </Suspense>
      {/* For a screen reader: another board has come in. */}
      <p className="sr-only" role="status">
        {`${title}: ${summary.join(", ")}`}
      </p>
      <LeaderboardHeader
        crumbs={crumbs}
        title={title}
        description={description}
        season={{
          name: seasonName,
          daysLeft,
          href: leaderboardHref(activeTab, { ...filters, period: "month" }),
        }}
      >
        {placesBoard ? (
          <Suspense fallback={dark}>
            <PlacesPodium {...query} places={placesBoard} season={seasonText} />
          </Suspense>
        ) : (
          playersBoard &&
          !followingView && (
            <Suspense fallback={dark}>
              <BoardPodium
                board={playersBoard}
                season={seasonText}
                signedIn={viewer !== null}
              />
            </Suspense>
          )
        )}
      </LeaderboardHeader>

      {/* Which board (tabs, then the place or kind), then how it's ranked
          and filtered. */}
      <div className={css.boards}>
        <BoardTabs tabs={boardTabs} />

        {board === "places" ? (
          <KindTabs
            items={PLACE_KINDS.map((kind) => ({
              key: kind,
              label: PLACE_KIND_LABELS[kind].many,
              count: placeCounts[kind] > 0 ? placeCounts[kind] : undefined,
              active: kind === by,
              href: leaderboardHref(activeTab, { ...filters, by: kind }),
            }))}
          />
        ) : (
          placed &&
          openScope !== "world" && (
            <PlaceSwitchRow
              scope={openScope}
              filter={filters.place}
              places={places}
              hrefFor={hrefForPlace}
            />
          )
        )}

        <FilterBar summary={summary}>
          {viewer && board === "players" && !placed && !pick && (
            <BarMenu
              caption="Show"
              groupLabel="Whose ranks"
              items={[
                {
                  key: "everyone",
                  label: "Everyone",
                  active: !followingView,
                  href: worldHref,
                },
                {
                  key: "following",
                  label: "People I follow",
                  active: followingView,
                  href: leaderboardHref(activeTab, {
                    ...players,
                    view: "following",
                  }),
                },
              ]}
            />
          )}
          <BarMenu
            caption="Rank by"
            groupLabel="Ranking"
            items={tabs.map((tab) => ({
              key: tab.id,
              label: tab.label,
              active: tab.id === activeTab,
              href: leaderboardHref(tab.id, filters),
            }))}
          />
          <Suspense fallback={null}>
            <LeaderboardFilters />
          </Suspense>
        </FilterBar>
      </div>

      <div className={css.body}>
        {askWho ? (
          <FollowingSignIn />
        ) : pick ? (
          <PlacePicker
            scope={pick}
            places={places}
            hrefFor={hrefForPlace}
            signedIn={viewer !== null}
          />
        ) : (
          <Suspense fallback={<LeaderboardSkeleton />}>
            {placesBoard ? (
              <PlacesBody {...query} places={placesBoard} />
            ) : (
              playersBoard && <BoardBody {...query} board={playersBoard} />
            )}
          </Suspense>
        )}
      </div>
    </div>
  );
}
