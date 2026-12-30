import type { ReactNode } from "react";
import Link from "@/components/Link";
import DevLookup from "@/components/landing/arcade/DevLookup";
import { SIGN_IN_HREF } from "@/components/landing/arcade/types";
import css from "@/components/leaderboard/board.module.css";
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
      className={`${css.panel} ${css.climbers}`}
    >
      <h2 id="climbers-heading">
        Biggest climbers{since ? ` since ${since}` : ""}
      </h2>
      <ul>
        {climbers.map((c) => (
          <li key={c.username}>
            <span>
              <span aria-hidden="true">▲</span>
              <span className="sr-only">Up </span>
              {c.places}
            </span>
            <Link href={`/u/${c.username.toLowerCase()}`} title={c.username}>
              {c.username}
            </Link>
            <span>now {fmt.format(c.rank)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The size of the open board, beside the podium. */
export function Totals({
  items,
}: {
  items: Array<{ label: string; value: number }>;
}) {
  return (
    <dl className={css.totals}>
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{fmt.format(item.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Beside the podium, for somebody signed out. */
export function StageInvite({ place }: { place?: string }) {
  return (
    <div className={css.invite}>
      <div>
        <h2>Could this be you?</h2>
        <p>
          Sign in with GitHub to see where you&apos;d land
          {place ? ` in ${place}` : ""}.
        </p>
      </div>
      <a href={SIGN_IN_HREF} className="nd-btn">
        Sign in
      </a>
    </div>
  );
}

/** Heading for the Following view: how many people you follow are ranked. */
export function FollowingHeader({ count }: { count: number }) {
  return (
    <section
      aria-label="Players you follow"
      className={`${css.panel} ${css.following}`}
    >
      <h2>Your circle</h2>
      <p>
        {count === 0
          ? "Nobody you follow on GitHub is on the board yet. Share your profile and challenge them to join."
          : `${fmt.format(count)} ${count === 1 ? "player" : "players"} you follow on GitHub ${count === 1 ? "is" : "are"} on the board. Ranks are their global ranks.`}
      </p>
    </section>
  );
}

/** One message in place of the board: nothing found, no connection. */
export function BoardMessage({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className={css.message}>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </section>
  );
}

/** The Following view needs to know who you are. */
export function FollowingSignIn() {
  return (
    <BoardMessage
      title="See your circle"
      action={
        <a href={SIGN_IN_HREF} className="nd-btn">
          Sign in
        </a>
      }
    >
      Sign in with GitHub to see where the people you follow rank.
    </BoardMessage>
  );
}

/** For signed-out visitors: how to get on the board, or where someone would land. */
export function JoinPanel() {
  return (
    <section
      aria-labelledby="join-heading"
      className={`${css.panel} ${css.join}`}
    >
      <h2 id="join-heading">Not on the board?</h2>
      <p>
        Sign in with GitHub and join in one click. Your rank, tier and XP come
        from the activity you already have.
      </p>
      <a href={SIGN_IN_HREF} className="nd-btn">
        Join the board
      </a>
      <DevLookup className="mt-2 min-w-0" />
    </section>
  );
}
