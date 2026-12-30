"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "@/components/Link";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import type {
  DuelFighter,
  DuelResult,
  DuelRound,
  DuelStatKey,
  Side,
} from "@/lib/duel";
import { nth } from "../arena/fighters";
import { calm, format } from "../arena/motion";
import css from "./duel.module.css";
import { lightTowers, type Lamps, type TowerLight } from "./light";
import ShareDuel from "./ShareDuel";

/** What a round is called between the towers, and the time it covers. */
const SHORT: Record<DuelStatKey, [name: string, span?: string]> = {
  score: ["Score"],
  streak: ["Streak", "right now"],
  longestStreak: ["Best streak", "past year"],
  activeDays: ["Active days", "past year"],
  contributions: ["Contributions", "past year"],
  commits: ["Commits", "all time"],
  prs: ["Pull requests", "all time"],
  reviews: ["Reviews", "all time"],
};

const SIDES: Side[] = ["left", "right"];

/** Up to this width of the page the phone's picture is used, as in the CSS. */
const PHONE = 900;

/** When the first round is lit, how long each takes, and the pause before the
    verdict, in milliseconds. */
const FIRST = 650;
const EACH = 240;
const VERDICT = 520;

const value = (round: DuelRound, side: Side) => {
  const v = round[side];
  if (v === null) return "Hidden";
  return `${format(v)}${round.unit ?? ""}`;
};

/** The lights once `lit` rounds have been decided. */
function lamps({ rounds, winner }: DuelResult, lit: number): Lamps {
  const done = lit > rounds.length;
  const tower = (side: Side) => [
    ...rounds.map((round, i) => {
      if (round.winner === null) return 0.015;
      if (i >= lit) return 0.05;
      return round.winner === side ? 1 : round.winner === "tie" ? 0.17 : 0.05;
    }),
    !done ? 0.5 : winner === null ? 0.7 : winner === side ? 1.2 : 0.16,
  ];
  const sun = (side: Side) =>
    !done ? 0.07 : winner === null ? 0.3 : winner === side ? 0.72 : 0;
  return {
    left: tower("left"),
    right: tower("right"),
    sun: [sun("left"), sun("right")],
  };
}

const rank = (f: DuelFighter) =>
  f.rank === null
    ? f.member
      ? "Not on the board"
      : "Rank locked until they join"
    : `${f.rankEstimated ? "About " : ""}${nth(f.rank)}`;

/** How many letters a line of the name needs room for: its longest part, or
    more when it would take over three lines. */
const longest = (login: string) =>
  Math.max(
    login.length / 2.3,
    ...login.split("-").map((part) => part.length + 1)
  );

/**
 * The duel as a place: two towers in the dunes, with a block for each round.
 * The blocks are lit one by one on the side that wins them, then the eclipse
 * between the portraits burns in the winner's colour. Everything there is to
 * read is ordinary HTML pinned to the picture.
 */
export default function DuelStage({
  left,
  right,
  result,
  url,
  shareText,
}: {
  left: DuelFighter;
  right: DuelFighter;
  result: DuelResult;
  url: string;
  shareText: string;
}) {
  const root = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const light = useRef<TowerLight | null>(null);
  const wanted = useRef<Lamps>(lamps(result, 0));
  const [view, setView] = useState<"wide" | "tall" | null>(null);
  const [state, setState] = useState<"dark" | "lit" | "still">("dark");
  const { rounds, wins, winner, flawless } = result;
  const end = rounds.length + 1;
  /** How many rounds have been decided; one more once the verdict is in. */
  const [lit, setLit] = useState(0);
  const done = state === "dark" || lit >= end;
  const fighters = { left, right };

  useEffect(() => {
    const el = root.current!;
    const watcher = new ResizeObserver(() =>
      setView(el.clientWidth <= PHONE ? "tall" : "wide")
    );
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    if (!view) return;
    let gone = false;
    let made: TowerLight | undefined;
    const canvas = document.createElement("canvas");
    host.current!.replaceChildren(canvas);
    const seen = new IntersectionObserver(([entry]) =>
      made?.run(entry.isIntersecting)
    );
    lightTowers(canvas, view, calm()).then(
      (towers) => {
        if (gone) return towers.stop();
        made = light.current = towers;
        towers.set(wanted.current);
        seen.observe(canvas);
        if (calm()) setLit(end);
        setState("lit");
      },
      () => {
        // Without WebGL there is a finished picture; the rest still works.
        if (gone) return;
        const still = document.createElement("img");
        still.src = `/assets/duel/towers/${view}.avif`;
        still.alt = "";
        host.current!.replaceChildren(still);
        setLit(end);
        setState("still");
      }
    );
    return () => {
      gone = true;
      seen.disconnect();
      made?.stop();
      light.current = null;
    };
  }, [view, end]);

  useEffect(() => {
    wanted.current = lamps(result, lit);
    light.current?.set(wanted.current);
    if (state !== "lit" || lit >= end) return;
    const wait = lit === 0 ? FIRST : lit === end - 1 ? VERDICT : EACH;
    const next = window.setTimeout(() => setLit(lit + 1), wait);
    return () => window.clearTimeout(next);
  }, [state, lit, end, result]);

  const count = (side: Side) =>
    done
      ? wins[side]
      : rounds.slice(0, lit).filter((round) => round.winner === side).length;

  return (
    <section
      ref={root}
      aria-label="Result"
      className={css.stage}
      data-state={state}
      data-done={done ? "" : undefined}
    >
      <div className={css.scene}>
        <div ref={host} className={css.lights} aria-hidden="true" />

        {SIDES.map((side) => {
          const f = fighters[side];
          return (
            <div
              key={side}
              className={css.fighter}
              data-side={side}
              data-lost={winner !== null && winner !== side ? "" : undefined}
            >
              <div className={css.who}>
                <Link
                  href={`/u/${f.login.toLowerCase()}`}
                  style={{ "--longest": longest(f.login) } as CSSProperties}
                >
                  {f.login}
                </Link>
                <p>
                  {f.tier && `${TIER_STYLE[f.tier].label}, `}level {f.level}
                </p>
                <p>
                  {rank(f)}
                  {f.topLanguage && `, ${f.topLanguage}`}
                </p>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
              <img
                src={`https://avatars.githubusercontent.com/${encodeURIComponent(f.login)}?s=320`}
                alt=""
              />
            </div>
          );
        })}

        <p className={css.tally} aria-hidden="true">
          <span key={`left${count("left")}`}>{count("left")}</span>
          <i>:</i>
          <span key={`right${count("right")}`}>{count("right")}</span>
        </p>

        <ol className={css.rounds}>
          {rounds.map((round, i) => {
            const [name, span] = SHORT[round.key];
            const outcome =
              round.winner === null
                ? "no contest"
                : round.winner === "tie"
                  ? "tie"
                  : `@${fighters[round.winner].login} wins`;
            return (
              <li
                key={round.key}
                style={{ "--i": i } as CSSProperties}
                data-on={done || i < lit ? "" : undefined}
              >
                <span className="sr-only">
                  {round.label}: @{left.login} {value(round, "left")}, @
                  {right.login} {value(round, "right")}, {outcome}.
                </span>
                {SIDES.map((side) => (
                  <b
                    key={side}
                    data-side={side}
                    data-won={round.winner === side ? "" : undefined}
                    data-tie={round.winner === "tie" ? "" : undefined}
                    data-hidden={round[side] === null ? "" : undefined}
                    aria-hidden="true"
                  >
                    {value(round, side)}
                  </b>
                ))}
                <span className={css.name} aria-hidden="true">
                  {name}
                  {span && <small>{span}</small>}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      <div className={css.verdict}>
        <p>
          {winner ? (
            <>
              <span>{fighters[winner].login}</span>{" "}
              <span>
                wins {wins[winner]} to{" "}
                {wins[winner === "left" ? "right" : "left"]}
                {flawless && ", flawless"}
              </span>
            </>
          ) : (
            `A draw, ${wins.left} each`
          )}
        </p>
        <ShareDuel url={url} text={shareText} />
      </div>
    </section>
  );
}
