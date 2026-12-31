import type { CSSProperties } from "react";
import { Lock } from "lucide-react";
import Link from "@/components/Link";
import type { DuelRound, Side } from "@/lib/duel";

/** Rounds whose numbers a signed-out visitor sees. */
export const GUEST_ROUNDS = 3;

const fmt = new Intl.NumberFormat("en-US");

function value(round: DuelRound, side: Side) {
  const v = round[side];
  if (v === null) return "Hidden";
  return `${fmt.format(v)}${round.unit ?? ""}`;
}

/**
 * One full-width row per round. The winner's side is solid colour; the
 * loser's is filled as far as their number gets towards the winner's.
 *
 * With `signInHref` the reader is a guest: they get the first GUEST_ROUNDS
 * rounds and a way to sign in for the rest. Locked numbers are never rendered,
 * so this has to stay a server component.
 */
export default function DuelRounds({
  rounds,
  leftLogin,
  rightLogin,
  signInHref,
}: {
  rounds: DuelRound[];
  leftLogin: string;
  rightLogin: string;
  signInHref?: string;
}) {
  const open = signInHref ? rounds.slice(0, GUEST_ROUNDS) : rounds;
  const locked = rounds.slice(open.length);
  return (
    <>
      <ol className="cmp-rounds nd-bleed">
        {open.map((round, i) => {
          const result =
            round.winner === null
              ? "no contest"
              : round.winner === "tie"
                ? "tie"
                : `@${round.winner === "left" ? leftLogin : rightLogin} wins`;
          const best = Math.max(round.left ?? 0, round.right ?? 0);
          const side = (s: Side) => (
            <span
              aria-hidden="true"
              className="cmp-round__side"
              data-side={s}
              data-won={round.winner === s || undefined}
              data-hidden={round[s] === null || undefined}
              style={
                {
                  "--fill":
                    round.winner && best ? (round[s] ?? 0) / best : undefined,
                } as CSSProperties
              }
            >
              {value(round, s)}
            </span>
          );
          return (
            <li key={round.key} className="cmp-round">
              {side("left")}
              <span aria-hidden="true" className="cmp-round__label">
                <b>{i + 1}</b>
                {round.label}
                {round.winner === "tie" && <i>Tie</i>}
                {round.winner === null && <i>No contest</i>}
              </span>
              {side("right")}
              <span className="sr-only">
                {round.label}: @{leftLogin} {value(round, "left")}, @
                {rightLogin} {value(round, "right")}, {result}.
              </span>
            </li>
          );
        })}
      </ol>
      {signInHref && locked.length > 0 && (
        <>
          <Link
            href={signInHref}
            prefetch={false}
            rel="nofollow"
            className="cmp-unlock nd-bleed"
          >
            <Lock aria-hidden="true" />
            <span>
              <b>Sign in to see all {rounds.length} rounds</b> Free with GitHub
            </span>
          </Link>
          <ol
            className="cmp-rounds cmp-rounds--locked nd-bleed"
            start={open.length + 1}
          >
            {locked.map((round, i) => (
              <li key={round.key} className="cmp-round">
                <span
                  aria-hidden="true"
                  className="cmp-round__side"
                  data-side="left"
                >
                  <Lock />
                </span>
                <span className="cmp-round__label">
                  <b aria-hidden="true">{open.length + i + 1}</b>
                  {round.label}
                  <span className="sr-only">: sign in to see the numbers</span>
                </span>
                <span
                  aria-hidden="true"
                  className="cmp-round__side"
                  data-side="right"
                >
                  <Lock />
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}
