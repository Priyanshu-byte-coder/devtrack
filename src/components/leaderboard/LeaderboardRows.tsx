import { Fragment } from "react";
import Image from "next/image";
import Link from "@/components/Link";
import { Reveal } from "@/components/motion/Reveal";
import { stagger } from "@/lib/motion";
import SponsorBadge from "@/components/SponsorBadge";
import TierBadge from "@/components/gamification/TierBadge";
import LevelChip from "@/components/gamification/LevelChip";
import RankMovementBadge from "@/components/gamification/RankMovementBadge";
import RowsToggle from "@/components/leaderboard/RowsToggle";
import { collapsedOnlyClass, moreRowClass } from "@/components/leaderboard/bar";
import type { LeaderboardEntry } from "@/lib/leaderboard";
import type { RankMovement } from "@/lib/gamification/ranking";

const fmt = new Intl.NumberFormat("en-US");

export type LeaderboardTableRow = {
  entry: LeaderboardEntry;
  metricValue: number;
  isYou: boolean;
  isFollowed: boolean;
  isViewerBelow: boolean;
  level?: number;
  movement?: RankMovement;
};

/**
 * The ranked players table below the podium (or the full filtered list in the
 * Following view). Keeps every row in the DOM behind `RowsToggle` for crawlers
 * and jump-to-your-row links.
 */
export default function LeaderboardRows({
  rows,
  ariaLabel,
  metricColumnLabel,
  metricLabel,
  shownCount,
  collapseAt,
  hiddenRows,
  baselineLabel,
}: {
  rows: LeaderboardTableRow[];
  ariaLabel: string;
  metricColumnLabel: string;
  metricLabel: string;
  shownCount: number;
  collapseAt: number;
  hiddenRows: number;
  baselineLabel?: string;
}) {
  return (
    <section aria-label={ariaLabel} className="px-frame bg-[var(--card)]">
      {/* Column headings only make sense once the row is a real
          table; below `sm` each row reads as a card instead. */}
      <div
        aria-hidden="true"
        className="hidden border-b-4 border-dotted border-[var(--border)] px-4 py-3 font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)] sm:flex sm:items-center sm:gap-3"
      >
        <span className="w-12 shrink-0">Rank</span>
        <span className="w-9 shrink-0" />
        <span className="min-w-0 flex-1">Player</span>
        <span className="w-24 shrink-0 text-right">{metricColumnLabel}</span>
        <span className="hidden w-16 shrink-0 text-right md:block">Level</span>
      </div>

      <RowsToggle hidden={hiddenRows} noun="players">
        <ul className="divide-y-2 divide-dashed divide-[var(--border)]">
          {rows.map((row, index) => {
            const {
              entry,
              metricValue,
              isYou: you,
              isFollowed: followed,
              isViewerBelow,
              level,
              movement,
            } = row;
            const more = index >= collapseAt && !you;
            return (
              <Fragment key={entry.id}>
                {/* Rows hidden between the first screenful and
                    your row; none when yours comes right after. */}
                {you && index > collapseAt && !isViewerBelow && (
                  <li
                    aria-hidden="true"
                    className={`px-4 py-2 text-center font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)] ${collapsedOnlyClass}`}
                  >
                    · · · {fmt.format(index - collapseAt)} more · · ·
                  </li>
                )}
                {isViewerBelow && (
                  <li className="px-4 py-2 text-center font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                    {/* Collapsed, the hidden rows count too. */}
                    <span className={collapsedOnlyClass}>
                      · · ·{" "}
                      {fmt.format(entry.rank - shownCount - 1 + hiddenRows)}{" "}
                      more · · ·
                    </span>
                    <span className={moreRowClass}>
                      · · · {fmt.format(entry.rank - shownCount - 1)} more · · ·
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
                    {movement && (
                      <RankMovementBadge
                        movement={movement}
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
                        {fmt.format(metricValue)} {metricLabel}
                        {" · "}
                      </span>
                      {fmt.format(entry.commits)} commits ·{" "}
                      {fmt.format(entry.prs)} PRs · {entry.streak}d streak
                    </p>
                  </div>

                  <div className="hidden w-24 shrink-0 text-right sm:block">
                    <div className="font-pixel text-base tabular-nums text-[var(--card-foreground)]">
                      {fmt.format(metricValue)}
                    </div>
                    <div className="text-xs text-[var(--muted-foreground)]">
                      {metricLabel}
                    </div>
                  </div>

                  <div className="hidden w-16 shrink-0 justify-end md:flex">
                    {level !== undefined && <LevelChip level={level} />}
                  </div>
                </Reveal>
              </Fragment>
            );
          })}
        </ul>
      </RowsToggle>
    </section>
  );
}
