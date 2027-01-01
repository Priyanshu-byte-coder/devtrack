import type { ReactNode } from "react";
import Link from "@/components/Link";
import DevLookup from "@/components/landing/arcade/DevLookup";
import type { Climber } from "@/lib/gamification/ranking";
import { signInHref } from "@/lib/sign-in-href";

const fmt = new Intl.NumberFormat("en-US");

/** Who moved up the most since the last daily snapshot, on a strip of tape. */
export function Climbers({
  climbers,
  since,
}: {
  climbers: Climber[];
  since?: string;
}) {
  return (
    <section aria-labelledby="climbers-heading" className="lb-tape nd-bleed">
      <h2 id="climbers-heading">
        Biggest climbers{since ? ` since ${since}` : ""}
      </h2>
      <ul>
        {climbers.map((c) => (
          <li key={c.username}>
            <b>
              <span aria-hidden="true">▲</span>
              <span className="sr-only">Up </span>
              {c.places}
            </b>
            <Link href={`/u/${c.username.toLowerCase()}`}>@{c.username}</Link>
            <span>now #{c.rank}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Heading for the Following view: how many people you follow are ranked. */
export function FollowingHeader({ count }: { count: number }) {
  return (
    <header className="lb-title">
      <h2 className="nd-h2">Your circle</h2>
      <p>
        {count === 0
          ? "Nobody you follow on GitHub is on the board yet. Share your profile and challenge them to join."
          : `${fmt.format(count)} ${count === 1 ? "player" : "players"} you follow, at their global ranks`}
      </p>
    </header>
  );
}

/** Shown where the board would be: nothing to rank, or something is wrong. */
export function Notice({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="lb-notice">
      <h2 className="nd-h2">{title}</h2>
      <p>{children}</p>
      {action}
    </section>
  );
}

/** The Following view needs to know who you are. */
export function FollowingSignIn({ returnTo }: { returnTo: string }) {
  return (
    <Notice
      title="See your circle"
      action={
        <Link href={signInHref(returnTo)} rel="nofollow" className="nd-btn">
          Sign in with GitHub
        </Link>
      }
    >
      Sign in with GitHub to see where the people you follow rank.
    </Notice>
  );
}

/** For signed-out visitors: how to get on the board, or where someone would land. */
export function JoinPanel({ returnTo }: { returnTo: string }) {
  return (
    <section aria-labelledby="join-heading" className="lb-join">
      <div>
        <h2 id="join-heading" className="nd-h2">
          Not on the board?
        </h2>
        <p>
          Join free with GitHub. Your rank, tier and XP come from the activity
          you already have.
        </p>
        <Link href={signInHref(returnTo)} rel="nofollow" className="nd-btn">
          Sign in with GitHub
        </Link>
      </div>
      <DevLookup />
    </section>
  );
}
