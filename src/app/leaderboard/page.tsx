import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { formatDate } from "@/lib/date-utils";
import { parseLeaderboardLanguage } from "@/lib/leaderboard-languages";
import Link from "@/components/Link";
import Image from "next/image";
import { Fragment, Suspense } from "react";
import EmptyState from "@/components/EmptyState";
import { Reveal } from "@/components/motion/Reveal";
import { stagger } from "@/lib/motion";
import LeaderboardFilters from "@/components/leaderboard/LeaderboardFilters";
import LeaderboardSkeleton from "@/app/leaderboard/LeaderboardSkeleton";
import SponsorBadge from "@/components/SponsorBadge";
import Podium, {
  type PodiumChase,
  type PodiumPlace,
} from "@/components/leaderboard/Podium";
import { getFollowing } from "@/lib/github-following";
import DevLookup from "@/components/landing/arcade/DevLookup";
import SponsorSlot from "@/components/sponsor/SponsorSlot";
import { SIGN_IN_HREF } from "@/components/landing/arcade/types";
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
  type Climber,
} from "@/lib/gamification/ranking";
import {
  getBaselineRanks,
  getProgressByUserIds,
  type Progress,
} from "@/lib/gamification/queries";
import TierBadge from "@/components/gamification/TierBadge";
import LevelChip from "@/components/gamification/LevelChip";
import RankMovementBadge from "@/components/gamification/RankMovementBadge";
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
  BoardTrail,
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
import RowsToggle from "@/components/leaderboard/RowsToggle";
import YouCard, { type YouChase } from "@/components/leaderboard/YouCard";
import {
  COLLAPSED_ROWS,
  collapsedOnlyClass,
  moreRowClass,
} from "@/components/leaderboard/bar";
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

          {rest.length > 0 && (
            <section
              aria-label={
                followingView
                  ? "You and the players you follow"
                  : `Ranks 4 to ${shown.length}`
              }
              className="px-frame bg-[var(--card)]"
            >
              {/* Column headings only make sense once the row is a real
                  table; below `sm` each row reads as a card instead. */}
              <div
                aria-hidden="true"
                className="hidden border-b-4 border-dotted border-[var(--border)] px-4 py-3 font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)] sm:flex sm:items-center sm:gap-3"
              >
                <span className="w-12 shrink-0">Rank</span>
                <span className="w-9 shrink-0" />
                <span className="min-w-0 flex-1">Player</span>
                <span className="w-24 shrink-0 text-right">
                  {activeMeta.label}
                </span>
                <span className="hidden w-16 shrink-0 text-right md:block">
                  Level
                </span>
              </div>

              <RowsToggle hidden={hiddenRows} noun="players">
                <ul className="divide-y-2 divide-dashed divide-[var(--border)]">
                  {rest.map((entry, index) => {
                    const you = isYou(entry);
                    const followed = !you && isFollowed(entry);
                    const more = index >= collapseAt && !you;
                    return (
                      <Fragment key={entry.id}>
                        {/* Rows hidden between the first screenful and
                            your row; none when yours comes right after. */}
                        {you && index > collapseAt && entry !== viewerBelow && (
                          <li
                            aria-hidden="true"
                            className={`px-4 py-2 text-center font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)] ${collapsedOnlyClass}`}
                          >
                            · · · {fmt.format(index - collapseAt)} more · · ·
                          </li>
                        )}
                        {entry === viewerBelow && (
                          <li className="px-4 py-2 text-center font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                            {/* Collapsed, the hidden rows count too. */}
                            <span className={collapsedOnlyClass}>
                              · · ·{" "}
                              {fmt.format(
                                entry.rank - shown.length - 1 + hiddenRows
                              )}{" "}
                              more · · ·
                            </span>
                            <span className={moreRowClass}>
                              · · · {fmt.format(entry.rank - shown.length - 1)}{" "}
                              more · · ·
                            </span>
                          </li>
                        )}
                        <Reveal
                          as="li"
                          id={you ? "you" : undefined}
                          className={`relative flex scroll-mt-24 items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--control)] ${
                            more ? moreRowClass : ""
                          } ${
                            you
                              ? "bg-accent/10 shadow-[inset_4px_0_0_0_var(--accent)]"
                              : followed
                                ? "shadow-[inset_4px_0_0_0_var(--accent-secondary)]"
                                : ""
                          }`}
                          y={8}
                          amount={0}
                          // The first screenful cascades in; rows further down
                          // just appear as they scroll into view.
                          delay={index < 15 ? index * stagger.tight : 0}
                        >
                          <span className="flex w-9 shrink-0 flex-col items-start gap-1 sm:w-12">
                            <span className="font-pixel text-sm tabular-nums text-[var(--muted-foreground)] sm:text-base">
                              {String(entry.rank).padStart(2, "0")}
                            </span>
                            {showMovement && (
                              <RankMovementBadge
                                movement={rankMovement(
                                  entry.rank,
                                  baseline.ranks[entry.id],
                                  baseline.date !== null
                                )}
                                since={baselineLabel}
                              />
                            )}
                          </span>

                          <Image
                            src={entry.avatarUrl}
                            alt=""
                            width={36}
                            height={36}
                            unoptimized
                            className="h-9 w-9 shrink-0 bg-[var(--control)]"
                          />

                          {/* min-w-0 and break-all let a long username wrap
                          instead of forcing the row wider than the screen. */}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                              {/* The whole row is the link, via the overlay. */}
                              <Link
                                href={entry.profileUrl.toLowerCase()}
                                title={entry.username}
                                className="min-w-0 break-all font-mono text-sm font-semibold text-[var(--card-foreground)] after:absolute after:inset-0 hover:text-[var(--accent)] focus-visible:text-[var(--accent)] focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:rounded"
                              >
                                @{entry.username}
                              </Link>
                              {you && (
                                <span className="shrink-0 font-pixel text-[10px] uppercase text-[var(--accent)]">
                                  You
                                </span>
                              )}
                              {followed && (
                                <span className="shrink-0 font-pixel text-[10px] uppercase text-[var(--accent-secondary)]">
                                  Following
                                </span>
                              )}
                              {entry.tier && (
                                <TierBadge
                                  tier={entry.tier}
                                  score={entry.scoreV2}
                                  compact
                                />
                              )}
                              {entry.isSponsor && (
                                <SponsorBadge
                                  className="shrink-0"
                                  labelClassName="hidden sm:inline"
                                />
                              )}
                            </div>

                            {/* On a phone the metric has no column of its own,
                            so it leads the secondary line instead. */}
                            <p className="text-xs text-[var(--muted-foreground)]">
                              <span className="font-semibold text-[var(--card-foreground)] sm:hidden">
                                {fmt.format(getMetricValue(entry, activeTab))}{" "}
                                {metricLabel}
                                {" · "}
                              </span>
                              {fmt.format(entry.commits)} commits ·{" "}
                              {fmt.format(entry.prs)} PRs · {entry.streak}d
                              streak
                            </p>
                          </div>

                          <div className="hidden w-24 shrink-0 text-right sm:block">
                            <div className="font-pixel text-base tabular-nums text-[var(--card-foreground)]">
                              {fmt.format(getMetricValue(entry, activeTab))}
                            </div>
                            <div className="text-xs text-[var(--muted-foreground)]">
                              {metricLabel}
                            </div>
                          </div>

                          <div className="hidden w-16 shrink-0 justify-end md:flex">
                            {(progress[entry.id]?.level ?? entry.level) !==
                              undefined && (
                              <LevelChip
                                level={
                                  progress[entry.id]?.level ?? entry.level!
                                }
                              />
                            )}
                          </div>
                        </Reveal>
                      </Fragment>
                    );
                  })}
                </ul>
              </RowsToggle>
            </section>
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

/** Who moved up the most since the last daily snapshot. */
function Climbers({
  climbers,
  since,
}: {
  climbers: Climber[];
  since?: string;
}) {
  return (
    <section
      aria-labelledby="climbers-heading"
      className="mb-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-2 border-dashed border-[var(--border)] px-4 py-3"
    >
      <h2
        id="climbers-heading"
        className="font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]"
      >
        Biggest climbers{since ? ` since ${since}` : ""}
      </h2>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {climbers.map((c) => (
          <li key={c.username} className="flex items-center gap-2 text-sm">
            <span className="font-pixel text-sm text-[var(--success)]">
              <span aria-hidden="true">▲</span>
              <span className="sr-only">Up </span>
              {c.places}
            </span>
            <Link
              href={`/u/${c.username.toLowerCase()}`}
              className="font-mono font-semibold text-[var(--card-foreground)] hover:text-[var(--accent)]"
            >
              @{c.username}
            </Link>
            <span className="text-xs text-[var(--muted-foreground)]">
              now #{c.rank}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Heading for the Following view: how many people you follow are ranked. */
function FollowingHeader({ count }: { count: number }) {
  return (
    <section
      aria-label="Players you follow"
      className="px-frame mb-8 bg-[var(--card)] px-4 py-4 sm:px-6"
    >
      <p className="font-pixel text-xs uppercase tracking-[0.16em] text-[var(--accent-secondary)]">
        Your circle
      </p>
      <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
        {count === 0
          ? "Nobody you follow on GitHub is on the board yet. Share your profile and challenge them to join."
          : `${fmt.format(count)} ${count === 1 ? "player" : "players"} you follow on GitHub ${count === 1 ? "is" : "are"} on the board. Ranks are their global ranks.`}
      </p>
    </section>
  );
}

/** The Following view needs to know who you are. */
function FollowingSignIn() {
  return (
    <section className="px-frame px-frame-accent bg-[var(--card)] px-6 py-10 text-center">
      <p className="font-pixel text-lg uppercase text-[var(--card-foreground)]">
        See your circle
      </p>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[var(--muted-foreground)]">
        Sign in with GitHub to see where the people you follow rank.
      </p>
      <div className="-m-1 mt-6">
        <a href={SIGN_IN_HREF} className="px-btn">
          Press start
        </a>
      </div>
    </section>
  );
}

/** For signed-out visitors: how to get on the board, or where someone would land. */
function JoinPanel() {
  return (
    <section
      aria-labelledby="join-heading"
      className="px-frame px-frame-accent mt-10 grid gap-8 bg-[var(--card)] p-6 md:grid-cols-2 md:items-center"
    >
      <div className="min-w-0">
        <h2
          id="join-heading"
          className="font-pixel text-2xl uppercase leading-none text-[var(--card-foreground)]"
        >
          Not on the board?
        </h2>
        <p className="mt-3 text-sm leading-6 text-[var(--muted-foreground)]">
          Sign in with GitHub and join in one click. Your rank, tier and XP come
          from the activity you already have.
        </p>
        <div className="-m-1 mt-5">
          <a href={SIGN_IN_HREF} className="px-btn">
            Press start
          </a>
        </div>
      </div>
      <DevLookup className="min-w-0" />
    </section>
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
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          {/* The heading names the open board, so the trail stops at its
              parent: World › India › Gujarat above "Ahmedabad". */}
          <BoardTrail
            crumbs={
              crumbs.length > 1 && crumbs[crumbs.length - 1].label === title
                ? crumbs.slice(0, -1)
                : crumbs
            }
          />
          <h1
            className={`mt-2 break-words font-pixel uppercase leading-none text-[var(--foreground)] ${
              // Long college names step down a size so they wrap less.
              title.length > 18
                ? "text-[clamp(1.5rem,3.5vw,2.5rem)]"
                : "text-[clamp(2rem,5vw,3.25rem)]"
            }`}
          >
            {title}
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted-foreground)]">
            {description}
          </p>
        </div>
        <Link
          href={leaderboardHref(activeTab, { ...filters, period: "month" })}
          className="px-frame flex items-baseline gap-2 bg-[var(--card)] px-3 py-2 transition-colors hover:bg-[var(--control)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:block sm:px-4 sm:py-3 sm:text-right"
        >
          {/* One line on a phone, a stacked box from sm up. */}
          <span className="block font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
            Season · {seasonName}
          </span>
          <span className="block font-pixel text-xs uppercase text-[var(--card-foreground)] sm:mt-1 sm:text-lg">
            {daysLeft} {daysLeft === 1 ? "day" : "days"} left
          </span>
        </Link>
      </header>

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
