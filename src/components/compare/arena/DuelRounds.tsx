import type { CSSProperties } from "react";
import type { DuelRound } from "@/lib/duel";
import css from "./duel.module.css";

const fmt = new Intl.NumberFormat("en-US");

function value(round: DuelRound, side: "left" | "right") {
  const v = round[side];
  return v === null ? "Hidden" : `${fmt.format(v)}${round.unit ?? ""}`;
}

/**
 * Every round of a full duel. Each bar splits at the left fighter's share and
 * both halves grow out from the split; the winner's half is lit.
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
    <ol className={css.rounds}>
      {rounds.map((round, i) => {
        const result =
          round.winner === null
            ? "no contest"
            : round.winner === "tie"
              ? "tie"
              : `@${round.winner === "left" ? leftLogin : rightLogin} wins`;
        const won = (side: "left" | "right") =>
          round.winner === side ? { "data-won": "" } : {};
        return (
          <li
            key={round.key}
            className={css.round}
            style={
              {
                "--i": i,
                "--share": Math.round(round.leftShare * 1000) / 10,
              } as CSSProperties
            }
            {...(round.winner === null ? { "data-hidden": "" } : {})}
          >
            <div className={css.line} aria-hidden="true">
              <span
                className={css.value}
                data-side="left"
                style={{ "--c": "var(--p1)" } as CSSProperties}
                {...won("left")}
              >
                {value(round, "left")}
              </span>
              <span className={css.label}>
                <b>{i + 1}</b>
                {round.label}
                {round.winner === "tie" && <span className={css.tie}>Tie</span>}
              </span>
              <span
                className={css.value}
                data-side="right"
                style={{ "--c": "var(--p2)" } as CSSProperties}
                {...won("right")}
              >
                {value(round, "right")}
              </span>
            </div>
            <span className="sr-only">
              {round.label}: @{leftLogin} {value(round, "left")}, @{rightLogin}{" "}
              {value(round, "right")}, {result}.
            </span>
            <div className={css.track} aria-hidden="true">
              <i {...won("left")} />
              <i {...won("right")} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
