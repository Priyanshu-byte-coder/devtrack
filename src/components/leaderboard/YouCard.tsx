import Link from "@/components/Link";
import { countryName } from "@/lib/places";
import {
  placeFilterKey,
  type MyRank,
  type PlaceFilter,
} from "@/lib/leaderboard-places";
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
const SEGMENTS = 20;

/**
 * The signed-in player's position, once, above the podium: their rank on
 * the open board, their ranks on every board they belong to (each a link),
 * and how far they are from the podium. It replaces the old My ranks strip,
 * the "where would you rank" banner and the podium's chase bar.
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
  if (ranks.length === 0 && filtered) {
    return (
      <section
        aria-label="Your rank"
        className="px-frame mb-8 bg-[var(--card)] px-4 py-4 sm:px-6"
      >
        <p className="font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--accent-secondary)]">
          You
        </p>
        <p className="mt-1 text-sm text-[var(--card-foreground)]">
          You aren&apos;t on this board with these filters. Clear them to see
          your rank.
        </p>
      </section>
    );
  }
  if (ranks.length === 0) {
    return (
      <section
        aria-label="Your rank"
        className="px-frame mb-8 flex flex-wrap items-center justify-between gap-3 bg-[var(--card)] px-4 py-4 sm:px-6"
      >
        <div className="min-w-0">
          <p className="font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--accent-secondary)]">
            You
          </p>
          <p className="mt-1 text-sm text-[var(--card-foreground)]">
            You&apos;re not on the board yet. Make your profile public and your
            rank shows up with the next daily update.
          </p>
        </div>
        <Link href="/claim" className="px-btn px-btn-sm shrink-0">
          Join the leaderboard
        </Link>
      </section>
    );
  }

  const currentKey = placeFilterKey(current);
  const filled =
    chase?.kind === "chasing"
      ? Math.round(
          SEGMENTS *
            Math.min(1, chase.target > 0 ? chase.value / chase.target : 0)
        )
      : SEGMENTS;

  return (
    <section
      aria-label="Your rank"
      className="px-frame mb-8 bg-[var(--card)] px-4 py-4 sm:px-6"
    >
      <div className="grid gap-4 sm:grid-cols-[minmax(8rem,auto)_1fr] sm:items-center sm:gap-6">
        <div className="min-w-0">
          <p className="break-words font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--accent-secondary)]">
            You · {board}
          </p>
          {rank ? (
            <p className="mt-1 font-pixel text-3xl leading-none text-[var(--accent)]">
              #{fmt.format(rank.rank)}
              <span className="ml-1.5 text-xs text-[var(--muted-foreground)]">
                of {fmt.format(rank.total)}
              </span>
            </p>
          ) : (
            <p className="mt-1 text-sm leading-6 text-[var(--card-foreground)]">
              {wouldBe
                ? `If you were in ${board}, you'd be #${fmt.format(wouldBe.rank)} of ${fmt.format(wouldBe.total)}.`
                : "Not ranked here."}{" "}
              <Link
                href={SETTINGS_HREF}
                className="text-[var(--accent)] underline-offset-2 hover:underline"
              >
                Set your place
              </Link>
            </p>
          )}
        </div>

        <nav
          aria-label="My ranks"
          className="flex min-w-0 flex-wrap gap-1.5 sm:gap-2"
        >
          {/* The open board's rank is the big number; these are the
              others, each a link. */}
          {ranks
            .filter(
              (item) => !(rank && placeFilterKey(item.filter) === currentKey)
            )
            .map((item) => {
              const active = placeFilterKey(item.filter) === currentKey;
              return (
                <Link
                  key={item.scope}
                  href={hrefFor(item.filter)}
                  aria-current={active ? "page" : undefined}
                  title={`${SCOPE_LABELS[item.scope]}: #${item.rank} of ${fmt.format(item.total)}`}
                  className={`px-frame inline-flex min-w-0 max-w-full items-baseline gap-1.5 px-2 py-0.5 text-xs sm:px-2.5 sm:py-1 sm:text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                    active
                      ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                      : "bg-[var(--control)] text-[var(--card-foreground)] hover:bg-[var(--control-hover)]"
                  }`}
                >
                  <span className="shrink-0 font-pixel text-xs">
                    #{fmt.format(item.rank)}
                  </span>{" "}
                  <span className="min-w-0 break-words">{rankLabel(item)}</span>
                </Link>
              );
            })}
          {!hasPlace && (
            <Link
              href={SETTINGS_HREF}
              className="self-center text-sm text-[var(--accent)] underline-offset-2 hover:underline"
            >
              Add your state, city and college to see your ranks →
            </Link>
          )}
        </nav>
      </div>

      {chase && (
        <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-5">
          <div
            role="meter"
            aria-label="Progress toward third place"
            aria-valuemin={0}
            aria-valuemax={chase.kind === "chasing" ? chase.target : 1}
            aria-valuenow={
              chase.kind === "chasing" ? Math.min(chase.value, chase.target) : 1
            }
            className="grid gap-[3px] bg-[var(--control)] p-[3px]"
            style={{
              gridTemplateColumns: `repeat(${SEGMENTS}, minmax(0, 1fr))`,
            }}
          >
            {Array.from({ length: SEGMENTS }, (_, i) => (
              <span
                key={i}
                className={`h-2.5 ${i < filled ? "bg-[var(--accent)]" : "bg-[var(--card)]"}`}
              />
            ))}
          </div>
          <p className="font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--muted-foreground)]">
            {chase.kind === "chasing" ? (
              <>
                <span className="text-[var(--card-foreground)]">
                  {fmt.format(Math.max(1, chase.target - chase.value + 1))}
                </span>{" "}
                {chase.unit} to #3 ·{" "}
                <a href="#you" className="text-[var(--accent)] hover:underline">
                  Jump to your row
                </a>
              </>
            ) : (
              <span className="text-[var(--card-foreground)]">
                On the podium · defend your spot
              </span>
            )}
          </p>
        </div>
      )}
    </section>
  );
}
