import type { CSSProperties } from "react";
import type { DuelRound, Side } from "@/lib/duel";

const fmt = new Intl.NumberFormat("en-US");

function value(round: DuelRound, side: Side) {
  const v = round[side];
  if (v === null) return "Hidden";
  return `${fmt.format(v)}${round.unit ?? ""}`;
}

/**
 * One full-width row per round. The winner's side is solid colour; the
 * loser's is filled as far as their number gets towards the winner's.
 */
export default function DuelRounds({
  rounds,
  leftLogin,
  rightLogin,
}: {
  rounds: DuelRound[];
  leftLogin: string;
  rightLogin: string;
}) {
  return (
    <ol className="cmp-rounds nd-bleed">
      {rounds.map((round, i) => {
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
              {round.label}: @{leftLogin} {value(round, "left")}, @{rightLogin}{" "}
              {value(round, "right")}, {result}.
            </span>
          </li>
        );
      })}
    </ol>
  );
}
