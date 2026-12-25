import Link from "@/components/Link";
import DevLookup from "@/components/landing/arcade/DevLookup";
import { SIGN_IN_HREF } from "@/components/landing/arcade/types";
import type { Climber } from "@/lib/gamification/ranking";

const fmt = new Intl.NumberFormat("en-US");

/** Who moved up the most since the last daily snapshot. */
export function Climbers({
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
export function FollowingHeader({ count }: { count: number }) {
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
export function FollowingSignIn() {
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
export function JoinPanel() {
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
