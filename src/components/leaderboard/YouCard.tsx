import Link from "@/components/Link";
import RankWatcher from "@/components/gamification/RankWatcher";
import { countryName } from "@/lib/places";
import {
  placeFilterKey,
  type MyRank,
  type PlaceFilter,
} from "@/lib/leaderboard-places";
import type { LeaderboardMembership } from "@/lib/leaderboard-membership";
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

/** How far the viewer is from third place on this board. */
export type YouChase =
  | { kind: "on-podium" }
  | { kind: "chasing"; value: number; target: number; unit: string };

const SETTINGS_HREF = "/dashboard/settings#settings-leaderboard";
const STEPS = 20;

/** The climb to third place: twenty steps, filled up to where you are. */
function Climb({ chase }: { chase: YouChase }) {
  const chasing = chase.kind === "chasing";
  const filled =
    chasing && chase.target > 0
      ? Math.round(STEPS * Math.min(1, chase.value / chase.target))
      : STEPS;
  return (
    <div className="lb-climb">
      <div
        role="meter"
        aria-label="Progress toward third place"
        aria-valuemin={0}
        aria-valuemax={chasing ? chase.target : 1}
        aria-valuenow={chasing ? Math.min(chase.value, chase.target) : 1}
      >
        {Array.from({ length: STEPS }, (_, i) => (
          <span
            key={i}
            data-on={i < filled || undefined}
            style={{ height: `${20 + i * 4.2}%` }}
          />
        ))}
      </div>
      <p>
        {chasing ? (
          <>
            <b>{fmt.format(Math.max(1, chase.target - chase.value + 1))}</b>{" "}
            {chase.unit} to #3{" "}
            <a href="#you" className="nd-link">
              Jump to your row
            </a>
          </>
        ) : (
          "On the podium. Defend your spot."
        )}
      </p>
    </div>
  );
}

/**
 * The signed-in player's position, once, above the podium: their rank on the
 * open board, how far they are from the podium, and their ranks on every
 * other board they belong to (each a link).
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
  membership = "out",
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
  /** For someone with no rank: whether one is coming. */
  membership?: LeaderboardMembership;
}) {
  if (ranks.length === 0 && !filtered && membership !== "out") {
    return (
      <section aria-label="Your rank" className="lb-you">
        <div className="lb-you__slab">
          <RankWatcher
            board="all"
            start={membership === "new" ? "counting" : "late"}
            titleClass="nd-h3"
          />
        </div>
      </section>
    );
  }
  if (ranks.length === 0) {
    return (
      <section aria-label="Your rank" className="lb-you">
        <div className="lb-you__slab">
          <div className="lb-you__copy">
            <h2 className="nd-h3">
              {filtered
                ? "You aren't on this board"
                : "You're not on the board yet"}
            </h2>
            <p>
              {filtered
                ? "Clear the filters to see your rank."
                : "Make your profile public and your rank shows up in about a minute."}
            </p>
          </div>
          {!filtered && (
            <Link href="/claim" className="nd-btn">
              Join the leaderboard
            </Link>
          )}
        </div>
      </section>
    );
  }

  const currentKey = placeFilterKey(current);
  // The open board's rank is the big number; these are the others.
  const others = ranks.filter(
    (item) => !(rank && placeFilterKey(item.filter) === currentKey)
  );

  return (
    <section aria-label="Your rank" className="lb-you">
      <div className="lb-you__slab">
        <div className="lb-you__copy">
          <h2 className="nd-h3">You · {board}</h2>
          {rank ? (
            <p>
              <b className="lb-you__rank">#{fmt.format(rank.rank)}</b> of{" "}
              {fmt.format(rank.total)}
            </p>
          ) : (
            <p>
              {wouldBe
                ? `If you were in ${board}, you'd be #${fmt.format(wouldBe.rank)} of ${fmt.format(wouldBe.total)}.`
                : "Not ranked here."}{" "}
              <Link href={SETTINGS_HREF} className="nd-link">
                Set your place
              </Link>
            </p>
          )}
        </div>
        {chase && <Climb chase={chase} />}
      </div>
      <nav aria-label="My ranks" className="lb-chips">
        {others.map((item) => (
          <Link
            key={item.scope}
            href={hrefFor(item.filter)}
            title={`${SCOPE_LABELS[item.scope]}: #${item.rank} of ${fmt.format(item.total)}`}
            data-board={item.scope}
            className="nd-line nd-chip"
          >
            <b>#{fmt.format(item.rank)}</b> {rankLabel(item)}
          </Link>
        ))}
        {!hasPlace && (
          <Link href={SETTINGS_HREF} className="nd-link">
            Add your state, city and college to see your ranks
          </Link>
        )}
      </nav>
    </section>
  );
}
