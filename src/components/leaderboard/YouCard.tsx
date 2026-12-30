import type { CSSProperties } from "react";
import Link from "@/components/Link";
import { countryName } from "@/lib/places";
import {
  placeFilterKey,
  type MyRank,
  type PlaceFilter,
} from "@/lib/leaderboard-places";
import css from "@/components/leaderboard/board.module.css";
import { SCOPE_LABELS } from "@/components/leaderboard/PlaceScope";

const fmt = new Intl.NumberFormat("en-US");

/** A rank's board, in a few words: "World", "India", "Gujarat", "Pune". */
export function rankLabel(rank: MyRank): string {
  if (rank.scope === "world") return "World";
  if (rank.scope === "country") return countryName(rank.filter.country ?? "");
  if (rank.scope === "state") return rank.filter.region ?? "";
  if (rank.scope === "city") return rank.filter.city ?? "";
  return rank.filter.college ?? "";
}

/** How far the viewer is from the player above, and from third place. */
export type YouChase =
  | { kind: "on-podium" }
  | {
      kind: "chasing";
      value: number;
      /** Third place's value. */
      target: number;
      unit: string;
      /** The player one place up. */
      next: { username: string; value: number };
    };

/** "1 point", "96 points". */
const amount = (n: number, unit: string) =>
  n <= 1 ? `1 ${unit.replace(/s$/, "")}` : `${fmt.format(n)} ${unit}`;

const SETTINGS_HREF = "/dashboard/settings#settings-leaderboard";

/**
 * The signed-in player's position, once, under the podium: their rank on the
 * open board, what it takes to pass the next player and to reach the top
 * three, and their ranks on every other board they belong to, each a link.
 */
export default function YouCard({
  board,
  avatarUrl,
  rank,
  ranks,
  current,
  hrefFor,
  hasPlace,
  chase,
  wouldBe,
  filtered = false,
}: {
  /** The open board's name in a sentence: "the world", "Gujarat, India". */
  board: string;
  avatarUrl?: string;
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
      <section aria-label="Your rank" className={css.you}>
        <p>
          {filtered
            ? "You aren't on this board with these filters. Clear them to see your rank."
            : "You're not on the board yet. Make your profile public and your rank shows up with the next daily update."}
        </p>
        {!filtered && (
          <Link href="/claim" className="nd-btn">
            Join the leaderboard
          </Link>
        )}
      </section>
    );
  }

  const currentKey = placeFilterKey(current);
  const share =
    chase?.kind === "chasing" && chase.target > 0
      ? Math.min(1, chase.value / chase.target)
      : 1;

  return (
    <section aria-label="Your rank" className={css.you}>
      <div className={css.standing}>
        {avatarUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, already sized by the URL
          <img src={avatarUrl} alt="" width={68} height={68} />
        )}
        <div className="min-w-0">
          <h2>You in {board}</h2>
          {rank ? (
            <p>
              <b>#{fmt.format(rank.rank)}</b>{" "}
              <span>of {fmt.format(rank.total)}</span>
            </p>
          ) : (
            <p>
              {wouldBe
                ? `If you were in ${board}, you'd be #${fmt.format(wouldBe.rank)} of ${fmt.format(wouldBe.total)}.`
                : "Not ranked here."}{" "}
              <Link href={SETTINGS_HREF}>Set your place</Link>
            </p>
          )}
        </div>
      </div>

      {chase && (
        <div className={css.climb}>
          {chase.kind === "chasing" ? (
            <>
              <p>
                <b>
                  {amount(chase.next.value - chase.value + 1, chase.unit)} to
                  pass {chase.next.username}
                </b>
                <a href="#you">Jump to your row</a>
              </p>
              <div
                role="meter"
                aria-label="Progress toward third place"
                aria-valuemin={0}
                aria-valuemax={chase.target}
                aria-valuenow={Math.min(chase.value, chase.target)}
                className={css.track}
                style={{ "--share": share.toFixed(3) } as CSSProperties}
              >
                <i />
                {avatarUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- the same picture as above
                  <img src={avatarUrl} alt="" />
                )}
              </div>
              <p>
                <span>
                  {amount(chase.target - chase.value + 1, chase.unit)} to reach
                  the top three
                </span>
              </p>
            </>
          ) : (
            <p>
              <b>You&apos;re in the top three. Defend your spot.</b>
            </p>
          )}
        </div>
      )}

      <nav aria-label="My ranks" className={css.chips}>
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
              className={`nd-line ${css.chip}`}
            >
              #{fmt.format(item.rank)} <span>{rankLabel(item)}</span>
            </Link>
          ))}
        {!hasPlace && (
          <Link href={SETTINGS_HREF}>
            Add your state, city and college to see your ranks there
          </Link>
        )}
      </nav>
    </section>
  );
}
