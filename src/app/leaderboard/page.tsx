import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { formatDate } from "@/lib/date-utils";
import { parseLeaderboardLanguage } from "@/lib/leaderboard-languages";
import Link from "@/components/Link";
import { Suspense } from "react";
import EmptyState from "@/components/EmptyState";
import LeaderboardFilters from "@/components/leaderboard/LeaderboardFilters";
import LeaderboardSkeleton from "@/app/leaderboard/LeaderboardSkeleton";
import Podium, {
  type PodiumChase,
  type PodiumPlace,
} from "@/components/leaderboard/Podium";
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
  type YourPlace,
} from "@/components/leaderboard/PlaceRankings";
import BarMenu from "@/components/leaderboard/BarMenu";
import FilterBar from "@/components/leaderboard/FilterBar";
import LeaderboardHeader from "@/components/leaderboard/LeaderboardHeader";
import {
  Climbers,
  FollowingHeader,
  FollowingSignIn,
  JoinPanel,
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

/** Larger avatar for the podium; leaderboard avatars are requested at 96px. */
function podiumAvatar(url: string) {
  return url.replace(/([?&])s=\d+/, "$1s=144");
}

// The part that suspends while data loads.
async function LeaderboardTable({
  activeTab,
  filters,
  viewer,
  viewerPlace,
}: {
  activeTab: LeaderboardTab;
  filters: LeaderboardFiltersState;
  viewer: Viewer;
  viewerPlace: PlaceFilter | null;
}) {
  const locale = await getLocale();
  const placed = hasPlaceFilter(filters.place);
  const hasFilters =
    Boolean(filters.lang) || filters.period !== "all" || placed;
  const followingView = filters.view === "following";

  if (followingView && !viewer) return <FollowingSignIn />;

  let [leaderboard, following] = await Promise.all([
    getLeaderboardData(false, { period: filters.period }),
    viewer
      ? getFollowing(viewer.login, viewer.token)
      : Promise.resolve(new Set<string>()),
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
  const metricLabel =
    activeTab === "streak" || activeTab === "overall"
      ? activeMeta.metric
      : periods[filters.period];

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
    ? formatDate(`${baseline.date}T00:00:00Z`, locale, {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      })
    : undefined;

  // Profile links are lowercased here and in the rows below: profiles live
  // at the lowercase login, and a cached board can still hold the old
  // mixed-case URLs, each a redirect hop for every crawler.
  const podium: PodiumPlace[] = rows.slice(0, 3).map((entry) => ({
    username: entry.username,
    avatarUrl: podiumAvatar(entry.avatarUrl),
    profileUrl: entry.profileUrl.toLowerCase(),
    value: fmt.format(getMetricValue(entry, activeTab)),
    valueLabel: metricLabel,
    tier: entry.tier,
    scoreV2: entry.scoreV2,
    isYou: isYou(entry),
    isFollowed: isFollowed(entry),
  }));
  const viewerIndex = rows.findIndex(isYou);
  // Signed out, the podium asks them in. Signed in, YouCard shows their
  // rank and the climb to third, once.
  const podiumChase: PodiumChase | undefined = viewer
    ? undefined
    : {
        kind: "signed-out",
        place: placed ? placeLabel(filters.place) : undefined,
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
  const podiumCaption = [
    activeMeta.label,
    activeTab === "streak" ? null : periods[filters.period],
    filters.lang ?? null,
    placed ? placeLabel(filters.place) : null,
  ]
    .filter(Boolean)
    .join(" · ");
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
  const viewerOnBoard = rows.some(isYou);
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
    };
  });

  return (
    <>
      {!hasFilters && rows.length > 0 && (
        <JsonLd data={leaderboardJsonLd(rows.slice(0, 50))} />
      )}

      {!leaderboard ? (
        <div className="px-frame bg-[var(--card)] px-4 py-12 text-center">
          <p className="font-pixel text-sm uppercase text-[var(--card-foreground)]">
            Connection lost
          </p>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Leaderboard data is temporarily unavailable.
          </p>
          <Link href="/leaderboard" className="px-btn mt-6">
            Retry
          </Link>
        </div>
      ) : rows.length === 0 ? (
        <div className="px-frame bg-[var(--card)]">
          <EmptyState
            icon="🏆"
            title={
              hasFilters
                ? "No leaderboard results for these filters"
                : "No public profiles yet"
            }
            description={
              placed
                ? `Nobody on the board has set ${placeLabel(filters.place)} yet. Add yours in Settings, or clear the filter to view the full leaderboard.`
                : hasFilters
                  ? "Try a broader language or time filter, or clear filters to view the full leaderboard."
                  : "No public profiles yet - be the first to enable yours in Settings!"
            }
            actionLabel={hasFilters ? undefined : "Go to Settings"}
            actionHref={hasFilters ? undefined : "/dashboard/settings"}
          />
        </div>
      ) : (
        <>
          {viewer && !followingView && (
            <YouCard
              board={placed ? placeLabel(filters.place) : "World"}
              rank={
                myBoardRank
                  ? { rank: myBoardRank.rank, total: myBoardRank.total }
                  : null
              }
              ranks={ranks}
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
              chase={myBoardRank ? youChase : null}
              wouldBe={
                placeRank && !placeRank.inPlace
                  ? { rank: placeRank.rank, total: placeRank.total }
                  : null
              }
            />
          )}

          {followingView ? (
            <FollowingHeader count={followedOnBoard} />
          ) : (
            <Podium
              places={podium}
              caption={podiumCaption}
              chase={podiumChase}
            />
          )}

          {climbers.length > 0 && (
            <Climbers climbers={climbers} since={baselineLabel} />
          )}

          {tableRows.length > 0 && (
            <LeaderboardRows
              rows={tableRows}
              ariaLabel={
                followingView
                  ? "You and the players you follow"
                  : `Ranks 4 to ${shown.length}`
              }
              metricColumnLabel={activeMeta.label}
              metricLabel={metricLabel}
              shownCount={shown.length}
              collapseAt={collapseAt}
              hiddenRows={hiddenRows}
              baselineLabel={baselineLabel}
            />
          )}

          {listRows.length > shown.length && (
            <p className="mt-3 font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--muted-foreground)]">
              Top {fmt.format(shown.length)} of {fmt.format(listRows.length)}{" "}
              players
            </p>
          )}

          <p className="mt-3 text-right font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--muted-foreground)]">
            Updated{" "}
            {formatDate(leaderboard.generatedAt, locale, {
              timeZone: "UTC",
              dateStyle: "medium",
              timeStyle: "short",
            })}{" "}
            UTC
          </p>
        </>
      )}

      <SponsorSlot className="mt-8" />

      {/* Signed in, YouCard already says how to join. */}
      {!viewer && !viewerOnBoard && <JoinPanel />}
    </>
  );
}

/**
 * The Places board: every place of the chosen kind, ranked by its best
 * players' stat on this tab's board (with the period and language filters).
 */
async function PlacesTable({
  activeTab,
  filters,
  viewer,
  viewerPlace,
}: {
  activeTab: LeaderboardTab;
  filters: LeaderboardFiltersState;
  viewer: Viewer;
  viewerPlace: PlaceFilter | null;
}) {
  let [leaderboard, members] = await Promise.all([
    getLeaderboardData(false, { period: filters.period }),
    loadPlaceMembers(),
  ]);
  if (leaderboard && filters.lang) {
    leaderboard = await filterLeaderboardByLanguage(leaderboard, filters.lang);
  }
  if (!leaderboard) {
    return (
      <div className="px-frame bg-[var(--card)] px-4 py-12 text-center">
        <p className="font-pixel text-sm uppercase text-[var(--card-foreground)]">
          Connection lost
        </p>
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">
          Leaderboard data is temporarily unavailable.
        </p>
      </div>
    );
  }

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
  const kindHref = (kind: PlaceKind) =>
    leaderboardHref(activeTab, { ...filters, by: kind });

  return (
    <>
      <PlaceRankings
        kind={filters.by}
        standings={standings}
        mine={mine}
        pending={pending}
        waiting={waiting}
        metric={{ label: activeMeta.label, unit: chaseUnit[activeTab] }}
        signedIn={viewer !== null}
        yours={yours}
        kindHref={kindHref}
        boardHref={(place) =>
          leaderboardHref(activeTab, {
            ...filters,
            board: "players",
            view: "everyone",
            place,
            pick: undefined,
          })
        }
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
  const locale = await getLocale();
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
  const seasonName = formatDate(new Date(), locale, {
    month: "short",
    year: "numeric",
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

  return (
    <>
      <LeaderboardHeader
        crumbs={crumbs}
        title={title}
        description={description}
        seasonName={seasonName}
        daysLeft={daysLeft}
        seasonHref={leaderboardHref(activeTab, { ...filters, period: "month" })}
      />

      {/* One panel: which board (tabs, then the place or kind), then how
          it's ranked and filtered. */}
      <div className="px-frame mb-8 bg-[var(--card)]">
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

      {board === "places" ? (
        <Suspense
          key={`places-${activeTab}-${filters.lang ?? ""}-${filters.period}-${by}`}
          fallback={<LeaderboardSkeleton />}
        >
          <PlacesTable
            activeTab={activeTab}
            filters={filters}
            viewer={viewer}
            viewerPlace={viewerPlace}
          />
        </Suspense>
      ) : pick ? (
        <PlacePicker
          scope={pick}
          places={places}
          hrefFor={hrefForPlace}
          signedIn={viewer !== null}
        />
      ) : (
        <Suspense
          key={`${activeTab}-${filters.lang ?? ""}-${filters.period}-${filters.view}-${placeFilterKey(filters.place)}`}
          fallback={<LeaderboardSkeleton />}
        >
          <LeaderboardTable
            activeTab={activeTab}
            filters={followingView ? { ...filters, place: {} } : filters}
            viewer={viewer}
            viewerPlace={viewerPlace}
          />
        </Suspense>
      )}
    </>
  );
}
