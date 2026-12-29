import { Fragment } from "react";
import Image from "next/image";
import Link from "@/components/Link";
import city from "@/components/city/city.module.css";
import RowsToggle from "@/components/leaderboard/RowsToggle";
import { collapsedOnlyClass, moreRowClass } from "@/components/leaderboard/bar";
import type { LeaderboardEntry } from "@/lib/leaderboard";
import type { RankMovement } from "@/lib/gamification/ranking";
import TierLabel from "./TierLabel";
import css from "./board.module.css";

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

/** ▲3, ▼1 or New under a rank. Nothing when there is no baseline. */
function Movement({
  movement,
  since,
}: {
  movement: RankMovement;
  /** The baseline's date, for the tooltip. */
  since?: string;
}) {
  if (movement.kind === "none") return null;
  const when = since ? ` since ${since}` : "";
  if (movement.kind === "same" || movement.kind === "new") {
    const text = movement.kind === "new" ? "New on the board" : "No change";
    return (
      <span className={css.move} title={`${text}${when}`}>
        <span aria-hidden="true">{movement.kind === "new" ? "New" : "–"}</span>
        <span className="sr-only">{text}</span>
      </span>
    );
  }
  const up = movement.kind === "up";
  const text = `${up ? "Up" : "Down"} ${movement.places}`;
  return (
    <span
      className={`${css.move} ${up ? css.up : css.down}`}
      title={`${text}${when}`}
    >
      <span aria-hidden="true">
        {up ? "▲" : "▼"}
        {movement.places}
      </span>
      <span className="sr-only">
        {text} {movement.places === 1 ? "place" : "places"}
        {when}
      </span>
    </span>
  );
}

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
    <section aria-label={ariaLabel} className={css.list}>
      {/* On a phone each row reads as a card, without column headings. */}
      <div aria-hidden="true" className={css.head}>
        <span>Rank</span>
        <span />
        <span>Player</span>
        <span>{metricColumnLabel}</span>
        <span className={css.extra}>Level</span>
      </div>

      <RowsToggle hidden={hiddenRows} noun="players">
        <ul className={city.rows}>
          {rows.map((row, index) => {
            const { entry, metricValue, isYou, isViewerBelow, movement } = row;
            const more = index >= collapseAt && !isYou;
            return (
              <Fragment key={entry.id}>
                {/* Rows hidden between the first screenful and
                    your row; none when yours comes right after. */}
                {isYou && index > collapseAt && !isViewerBelow && (
                  <li
                    aria-hidden="true"
                    className={`${css.gap} ${collapsedOnlyClass}`}
                  >
                    {fmt.format(index - collapseAt)} more
                  </li>
                )}
                {isViewerBelow && (
                  <li className={css.gap}>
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
                <li
                  id={isYou ? "you" : undefined}
                  className={`${css.row} ${more ? moreRowClass : ""}`}
                  data-you={isYou ? "" : undefined}
                  data-followed={row.isFollowed ? "" : undefined}
                >
                  <span className={css.place}>
                    {entry.rank}
                    {movement && (
                      <Movement movement={movement} since={baselineLabel} />
                    )}
                  </span>

                  <Image
                    src={entry.avatarUrl}
                    alt=""
                    width={44}
                    height={44}
                    unoptimized
                    className={city.face}
                  />

                  <div className={css.who}>
                    <div>
                      <Link
                        href={entry.profileUrl.toLowerCase()}
                        className={css.name}
                      >
                        @{entry.username}
                      </Link>
                      {isYou && <span className={css.tag}>You</span>}
                      {row.isFollowed && (
                        <span className={css.small}>Following</span>
                      )}
                      {entry.tier && <TierLabel tier={entry.tier} />}
                      {entry.isSponsor && (
                        <span
                          className={css.small}
                          title="GitHub Sponsor: thank you for supporting DevTrack!"
                        >
                          ♥ Sponsor
                        </span>
                      )}
                    </div>
                    <p className={css.facts}>
                      <span className={css.lead}>
                        {fmt.format(metricValue)} {metricLabel}
                        {" · "}
                      </span>
                      {fmt.format(entry.commits)} commits ·{" "}
                      {fmt.format(entry.prs)} PRs · {entry.streak}d streak
                    </p>
                  </div>

                  <div className={css.value}>
                    <b>{fmt.format(metricValue)}</b>
                    <small>{metricLabel}</small>
                  </div>

                  <div className={`${css.level} ${css.extra}`}>
                    {row.level !== undefined && `Level ${row.level}`}
                  </div>
                </li>
              </Fragment>
            );
          })}
        </ul>
      </RowsToggle>
    </section>
  );
}
