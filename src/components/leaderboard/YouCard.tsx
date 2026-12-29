import type { CSSProperties } from "react";
import Link from "@/components/Link";
import { countryName } from "@/lib/places";
import {
  placeFilterKey,
  type MyRank,
  type PlaceFilter,
} from "@/lib/leaderboard-places";
import { SCOPE_LABELS } from "@/components/leaderboard/PlaceScope";
import city from "@/components/city/city.module.css";
import css from "./board.module.css";

const fmt = new Intl.NumberFormat("en-US");

/** A rank's board, in a few words: "World", "India", "Gujarat", "Pune". */
export function rankLabel(rank: MyRank): string {
  if (rank.scope === "world") return "World";
  if (rank.scope === "country") return countryName(rank.filter.country ?? "");
  if (rank.scope === "state") return rank.filter.region ?? "";
  if (rank.scope === "city") return rank.filter.city ?? "";
  return rank.filter.college ?? "";
}

/** How far the viewer is from third place on this board. */
export type YouChase =
  | { kind: "on-podium" }
  | { kind: "chasing"; value: number; target: number; unit: string };

const SETTINGS_HREF = "/dashboard/settings#settings-leaderboard";

/**
 * The signed-in player's position, once, above the podium: their rank on
 * the open board, their ranks on every board they belong to (each a link),
 * and how far they are from the podium.
 */
export default function YouCard({
  board,
  rank,
  ranks,
  current,
  hrefFor,
  hasPlace,
  chase,
  wouldBe,
  filtered = false,
}: {
  /** The open board's name: "World", "Gujarat, India". */
  board: string;
  /** The viewer's rank on the open board, when they're on it. */
  rank: { rank: number; total: number } | null;
  /** The viewer's rank on each of their boards. Empty: not on the board. */
  ranks: MyRank[];
  current: PlaceFilter;
  hrefFor: (place: PlaceFilter) => string;
  hasPlace: boolean;
  chase: YouChase | null;
  /** On a place board they aren't in: the rank they'd have there. */
  wouldBe: { rank: number; total: number } | null;
  /** A language or period filter is on: missing may mean filtered out. */
  filtered?: boolean;
}) {
  if (ranks.length === 0) {
    return (
      <section aria-label="Your rank" className={css.split}>
        <div>
          <p className={city.title}>You</p>
          <p className={css.small}>
            {filtered
              ? "You aren't on this board with these filters. Clear them to see your rank."
              : "You're not on the board yet. Make your profile public and your rank shows up with the next daily update."}
          </p>
        </div>
        {!filtered && (
          <Link href="/claim" className={`${city.button} ${city.primary}`}>
            Join the leaderboard
          </Link>
        )}
      </section>
    );
  }

  const currentKey = placeFilterKey(current);

  return (
    <section aria-label="Your rank" className={css.split}>
      <div>
        <p className={css.small}>You · {board}</p>
        {rank ? (
          <p className={css.rank}>
            #{fmt.format(rank.rank)} <small>of {fmt.format(rank.total)}</small>
          </p>
        ) : (
          <p>
            {wouldBe
              ? `If you were in ${board}, you'd be #${fmt.format(wouldBe.rank)} of ${fmt.format(wouldBe.total)}.`
              : "Not ranked here."}{" "}
            <Link href={SETTINGS_HREF} className={css.link}>
              Set your place
            </Link>
          </p>
        )}
      </div>

      <nav aria-label="My ranks" className={css.pills}>
        {/* The open board's rank is the big number; these are the
            others, each a link. */}
        {ranks
          .filter(
            (item) => !(rank && placeFilterKey(item.filter) === currentKey)
          )
          .map((item) => (
            <Link
              key={item.scope}
              href={hrefFor(item.filter)}
              aria-current={
                placeFilterKey(item.filter) === currentKey ? "page" : undefined
              }
              title={`${SCOPE_LABELS[item.scope]}: #${item.rank} of ${fmt.format(item.total)}`}
              className={css.pill}
            >
              <b>#{fmt.format(item.rank)}</b> {rankLabel(item)}
            </Link>
          ))}
        {!hasPlace && (
          <Link href={SETTINGS_HREF} className={css.link}>
            Add your state, city and college to see your ranks
          </Link>
        )}
      </nav>

      {chase?.kind === "on-podium" && (
        <p className={css.small}>On the podium. Defend your spot.</p>
      )}
      {chase?.kind === "chasing" && (
        <div className={css.chase}>
          <div
            role="meter"
            aria-label="Progress toward third place"
            aria-valuemin={0}
            aria-valuemax={chase.target}
            aria-valuenow={Math.min(chase.value, chase.target)}
            className={city.meter}
            style={
              {
                "--v":
                  chase.target > 0
                    ? Math.min(1, chase.value / chase.target)
                    : 0,
                "--c": "var(--p1)",
              } as CSSProperties
            }
          />
          <p className={css.small}>
            {fmt.format(Math.max(1, chase.target - chase.value + 1))}{" "}
            {chase.unit} to #3 ·{" "}
            <a href="#you" className={css.link}>
              Jump to your row
            </a>
          </p>
        </div>
      )}
    </section>
  );
}
