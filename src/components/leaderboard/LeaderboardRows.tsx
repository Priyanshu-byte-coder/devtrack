import { Fragment, type CSSProperties } from "react";
import Image from "next/image";
import Link from "@/components/Link";
import SponsorBadge from "@/components/SponsorBadge";
import RankMovementBadge from "@/components/gamification/RankMovementBadge";
import { BANDS } from "@/components/leaderboard/people";
import RowsMotion from "@/components/leaderboard/RowsMotion";
import RowsToggle from "@/components/leaderboard/RowsToggle";
import { collapsedOnlyClass, moreRowClass } from "@/components/leaderboard/bar";
import css from "@/components/leaderboard/board.module.css";
import type { LeaderboardEntry } from "@/lib/leaderboard";
import type { RankMovement } from "@/lib/gamification/ranking";

const fmt = new Intl.NumberFormat("en-US");

/** What a board can rank by, in the order of the columns. */
const STATS = [
  { id: "overall", label: "Score", of: (e: LeaderboardEntry) => e.scoreV2 },
  { id: "commits", label: "Commits", of: (e: LeaderboardEntry) => e.commits },
  { id: "prs", label: "PRs", of: (e: LeaderboardEntry) => e.prs },
  { id: "streak", label: "Streak", of: (e: LeaderboardEntry) => e.streak },
] as const;

export type LeaderboardStat = (typeof STATS)[number]["id"];

export type LeaderboardTableRow = {
  entry: LeaderboardEntry;
  metricValue: number;
  isYou: boolean;
  isFollowed: boolean;
  isViewerBelow: boolean;
  level?: number;
  movement?: RankMovement;
  /** Their college, or else the place they play for. */
  place?: string;
  /** What is between them and the one ahead: "12 more points to pass ada". */
  gap?: string;
};

const bandOf = (entry: LeaderboardEntry) =>
  BANDS.find((band) => band.key === entry.tier);

/**
 * The ranked players below the podium (or the full filtered list in the
 * Following view). The line under each row is as long as its score next to the
 * leader's, in the colour of the player's tier. Keeps every row in the DOM
 * behind `RowsToggle` for crawlers and jump-to-your-row links.
 */
export default function LeaderboardRows({
  rows,
  ariaLabel,
  rankedBy,
  best,
  bands,
  board,
  shownCount,
  collapseAt,
  hiddenRows,
  baselineLabel,
}: {
  rows: LeaderboardTableRow[];
  ariaLabel: string;
  rankedBy: LeaderboardStat;
  /** The leader's value, for the length of the lines. */
  best: number;
  /** Name each tier where it begins: only when the ranking is by score. */
  bands: boolean;
  /** Which board this is, to notice another one. */
  board: string;
  shownCount: number;
  collapseAt: number;
  hiddenRows: number;
  baselineLabel?: string;
}) {
  const main = STATS.find((stat) => stat.id === rankedBy)!;
  const others = STATS.filter((stat) => stat !== main);
  return (
    <section
      aria-label={ariaLabel}
      className={css.rows}
      data-moves={rows.some((row) => row.movement) ? "" : undefined}
      data-tiers={bands ? undefined : ""}
    >
      {/* On a phone each row says what its numbers are instead. */}
      <div aria-hidden="true" className={css.head}>
        <span>Rank</span>
        <span />
        <span />
        <span>Developer</span>
        <span>{!bands && "Tier"}</span>
        {others.map((stat) => (
          <span key={stat.id}>{stat.label}</span>
        ))}
        <span>Level</span>
        <span>{main.label}</span>
      </div>

      <RowsToggle hidden={hiddenRows} noun="players" board={board}>
        <RowsMotion quick>
          {rows.map((row, index) => {
            const { entry, metricValue, isYou: you, isViewerBelow } = row;
            const more = index >= collapseAt && !you;
            const band = bandOf(entry);
            const begins =
              bands && band && rows[index - 1]?.entry.tier !== entry.tier;
            const tint = { "--tier": band?.color } as CSSProperties;
            return (
              <Fragment key={entry.id}>
                {/* Rows hidden between the first screenful and
                    your row; none when yours comes right after. */}
                {you && index > collapseAt && !isViewerBelow && (
                  <li
                    aria-hidden="true"
                    className={`${css.gap} ${collapsedOnlyClass}`}
                  >
                    {fmt.format(index - collapseAt)} more in between
                  </li>
                )}
                {isViewerBelow && (
                  <li className={css.gap}>
                    {/* Collapsed, the hidden rows count too. */}
                    <span className={collapsedOnlyClass}>
                      {fmt.format(entry.rank - shownCount - 1 + hiddenRows)}{" "}
                      more in between
                    </span>
                    <span className={moreRowClass}>
                      {fmt.format(entry.rank - shownCount - 1)} more in between
                    </span>
                  </li>
                )}
                {begins && (
                  <li
                    className={`${css.band} ${more ? moreRowClass : ""}`}
                    style={tint}
                  >
                    <b>{band.name}</b>
                    <span>
                      {band.from > 0
                        ? `from ${band.from} points`
                        : "everybody starts here"}
                    </span>
                  </li>
                )}
                <li
                  id={you ? "you" : undefined}
                  data-who={entry.username}
                  data-rank={entry.rank}
                  data-gap={row.gap}
                  className={`${css.row} ${you ? css.me : ""} ${more ? moreRowClass : ""}`}
                  style={
                    {
                      ...tint,
                      "--share": (best > 0
                        ? Math.min(1, metricValue / best)
                        : 0
                      ).toFixed(3),
                    } as CSSProperties
                  }
                >
                  <span className={css.rank}>{fmt.format(entry.rank)}</span>
                  <span className={css.move}>
                    {row.movement && (
                      <RankMovementBadge
                        movement={row.movement}
                        since={baselineLabel}
                      />
                    )}
                  </span>
                  <Image
                    src={entry.avatarUrl}
                    alt=""
                    width={44}
                    height={44}
                    unoptimized
                    className={css.face}
                  />
                  <div className={css.dev}>
                    {/* The whole row is the link, via the overlay. */}
                    <Link
                      href={entry.profileUrl.toLowerCase()}
                      title={entry.username}
                    >
                      {entry.username}
                    </Link>
                    {you && <span className={css.tag}>You</span>}
                    {row.isFollowed && (
                      <span className={css.tag}>Following</span>
                    )}
                    {entry.isSponsor && (
                      <SponsorBadge
                        className="ml-2 align-middle"
                        labelClassName="hidden sm:inline"
                      />
                    )}
                    {row.place && <small>{row.place}</small>}
                  </div>
                  <span className={css.tier}>{!bands && band?.name}</span>
                  <p className={css.stats}>
                    {others.map((stat) => {
                      const value = stat.of(entry);
                      return (
                        <span key={stat.id}>
                          {value === undefined ? "" : fmt.format(value)}
                          <i> {stat.label.replace(/^[CS]/, lower)}</i>
                        </span>
                      );
                    })}
                  </p>
                  <span className={css.level}>
                    {row.level !== undefined && (
                      <>
                        <span className="sr-only">Level </span>
                        {row.level}
                      </>
                    )}
                  </span>
                  <span className={css.main}>
                    <span className="sr-only">{main.label} </span>
                    {fmt.format(metricValue)}
                  </span>
                  {you ? (
                    <span />
                  ) : (
                    <Link
                      href={`/compare?vs=${encodeURIComponent(entry.username)}`}
                      aria-label={`Duel ${entry.username}`}
                      className={css.duel}
                      rel="nofollow"
                    >
                      Duel
                    </Link>
                  )}
                </li>
              </Fragment>
            );
          })}
        </RowsMotion>
      </RowsToggle>
    </section>
  );
}

const lower = (letter: string) => letter.toLowerCase();
