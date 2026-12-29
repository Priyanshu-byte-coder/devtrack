import type { ReactNode } from "react";
import Link from "@/components/Link";
import { SIGN_IN_HREF } from "@/components/landing/arcade/types";
import city from "@/components/city/city.module.css";
import type { Climber } from "@/lib/gamification/ranking";
import css from "./board.module.css";

const fmt = new Intl.NumberFormat("en-US");
const primary = `${city.button} ${city.primary}`;

/** Instead of a board: it couldn't load, it's empty, or it needs a sign-in. */
export function Message({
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
      <h2 className={city.heading}>{title}</h2>
      <p>{children}</p>
      {action}
    </section>
  );
}

/** Who moved up the most since the last daily snapshot. */
export function Climbers({
  climbers,
  since,
}: {
  climbers: Climber[];
  since?: string;
}) {
  return (
    <section aria-labelledby="climbers-heading" className={css.climbers}>
      <h2 id="climbers-heading" className={css.small}>
        Biggest climbers{since ? ` since ${since}` : ""}
      </h2>
      <ul>
        {climbers.map((c) => (
          <li key={c.username}>
            <span className={css.up}>
              <span aria-hidden="true">▲</span>
              <span className="sr-only">Up </span>
              {c.places}
            </span>{" "}
            <Link href={`/u/${c.username.toLowerCase()}`} className={css.link}>
              @{c.username}
            </Link>{" "}
            <span className={css.small}>now #{c.rank}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Heading for the Following view: how many people you follow are ranked. */
export function FollowingHeader({ count }: { count: number }) {
  return (
    <section aria-label="Players you follow" className={css.box}>
      <p className={city.title}>Your circle</p>
      <p className={css.small}>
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
    <Message
      title="See your circle"
      action={
        <a href={SIGN_IN_HREF} className={primary}>
          Sign in with GitHub
        </a>
      }
    >
      Sign in with GitHub to see where the people you follow rank.
    </Message>
  );
}

/** For signed-out visitors: how to get on the board. */
export function JoinPanel() {
  return (
    <section aria-labelledby="join-heading" className={css.join}>
      <div>
        <h2 id="join-heading" className={city.heading}>
          Not on the board?
        </h2>
        <p className={css.intro}>
          Sign in with GitHub and join in one click. Your rank, tier and XP come
          from the activity you already have.
        </p>
        <a href={SIGN_IN_HREF} className={primary}>
          Sign in with GitHub
        </a>
      </div>
    </section>
  );
}
