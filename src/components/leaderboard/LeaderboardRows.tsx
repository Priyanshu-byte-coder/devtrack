import { Fragment } from "react";
import Image from "next/image";
import Link from "@/components/Link";
import RowsToggle from "@/components/leaderboard/RowsToggle";
import Stats, { type Stat } from "@/components/leaderboard/Stats";
import { collapsedOnlyClass, moreRowClass } from "@/components/leaderboard/bar";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import { TIER_THRESHOLDS } from "@/lib/gamification/scoring";
import type { LeaderboardEntry } from "@/lib/leaderboard";
import type { RankMovement } from "@/lib/gamification/ranking";

const fmt = new Intl.NumberFormat("en-US");

export type LeaderboardTableRow = {
  entry: LeaderboardEntry;
  metricValue: number;
  /** What makes up the score. */
  stats: Stat[];
  isYou: boolean;
  isFollowed: boolean;
  isViewerBelow: boolean;
  level?: number;
  movement?: RankMovement;
};

/** Places won or lost since the last daily snapshot; nothing for no change. */
function Movement({
  movement,
  since,
}: {
  movement: RankMovement;
  since?: string;
}) {
  const when = since ? ` since ${since}` : "";
  if (movement.kind === "new")
    return (
      <span data-move="up" title={`New on the board${when}`}>
        New
      </span>
    );
  if (movement.kind !== "up" && movement.kind !== "down") return null;
  const up = movement.kind === "up";
  return (
    <span
      data-move={movement.kind}
      title={`${up ? "Up" : "Down"} ${movement.places}${when}`}
    >
      <span className="sr-only">{up ? "Up " : "Down "}</span>
      <span aria-hidden="true">{up ? "▲" : "▼"}</span>
      {movement.places}
    </span>
  );
}

/**
 * The ranked players below the podium, or the whole list in the Following
 * view. Every row is in the page, behind `RowsToggle`, for crawlers and for
 * "Jump to your row".
 */
export default function LeaderboardRows({
  rows,
  ariaLabel,
  metricLabel,
  shownCount,
  collapseAt,
  hiddenRows,
  baselineLabel,
  tierSteps,
}: {
  rows: LeaderboardTableRow[];
  ariaLabel: string;
  metricLabel: string;
  shownCount: number;
  collapseAt: number;
  hiddenRows: number;
  baselineLabel?: string;
  /** Rows are in score order: mark where each tier starts. */
  tierSteps: boolean;
}) {
  return (
    <section aria-label={ariaLabel}>
      <RowsToggle hidden={hiddenRows} noun="players">
        <ul className="lb-rows">
          {rows.map((row, index) => {
            const { entry, isYou: you } = row;
            const more = index >= collapseAt && !you ? moreRowClass : "";
            const tier = entry.tier;
            return (
              <Fragment key={entry.id}>
                {/* Rows hidden between the first screenful and
                    your row; none when yours comes right after. */}
                {you && index > collapseAt && !row.isViewerBelow && (
                  <li
                    aria-hidden="true"
                    className={`lb-gap ${collapsedOnlyClass}`}
                  >
                    {fmt.format(index - collapseAt)} more
                  </li>
                )}
                {row.isViewerBelow && (
                  <li className="lb-gap">
                    {/* Collapsed, the hidden rows count too. */}
                    <span className={collapsedOnlyClass}>
                      {fmt.format(entry.rank - shownCount - 1 + hiddenRows)}{" "}
                      more
                    </span>
                    <span className={moreRowClass}>
                      {fmt.format(entry.rank - shownCount - 1)} more
                    </span>
                  </li>
                )}
                {tierSteps && tier && tier !== rows[index - 1]?.entry.tier && (
                  <li className={`lb-tier ${more}`} data-tier={tier}>
                    <b>{TIER_STYLE[tier].label}</b>
                    <span>{TIER_THRESHOLDS[tier]}+ points</span>
                  </li>
                )}
                <li
                  id={you ? "you" : undefined}
                  className={`lb-row lb-player ${more}`}
                  data-tier={tier}
                  data-you={you || undefined}
                >
                  <span className="lb-rank">{fmt.format(entry.rank)}</span>
                  <Image
                    src={entry.avatarUrl}
                    alt=""
                    width={60}
                    height={60}
                    unoptimized
                    className="lb-face"
                  />
                  <div className="lb-who">
                    <Link
                      href={entry.profileUrl.toLowerCase()}
                      className="lb-cover"
                    >
                      @{entry.username}
                    </Link>
                    {you && <span className="lb-tag">You</span>}
                    {row.isFollowed && (
                      <span className="lb-tag">Following</span>
                    )}
                    <p>
                      {row.movement && (
                        <Movement
                          movement={row.movement}
                          since={baselineLabel}
                        />
                      )}
                      {tier && <b>{TIER_STYLE[tier].label}</b>}
                      {row.level !== undefined && (
                        <span>Level {row.level}</span>
                      )}
                      {entry.isSponsor && (
                        <span title="Sponsors DevTrack on GitHub">Sponsor</span>
                      )}
                    </p>
                  </div>
                  <Stats stats={row.stats} />
                  <p className="lb-score">
                    <b>{fmt.format(row.metricValue)}</b> {metricLabel}
                  </p>
                </li>
              </Fragment>
            );
          })}
        </ul>
      </RowsToggle>
    </section>
  );
}
