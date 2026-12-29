"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import css from "./arena.module.css";
import DuelForm from "./DuelForm";
import {
  BANDS,
  face,
  fromRow,
  indexOf,
  nth,
  type Fighter,
  type Row,
} from "./fighters";
import { runScene, type Scene } from "./scene";
import wide from "./wide.json";

/** How many pillars stand in each tier's light, lowest tier first. */
const LIT = [65, 91, 166, 124, 99, 25];

/** Each tier's name goes beside its pillar that sticks out furthest left. */
const LABELS = BANDS.map((band, i) => {
  const above = LIT.slice(i + 1).reduce((sum, n) => sum + n, 0);
  const [x, y] = wide.tops
    .slice(above, above + LIT[i])
    .reduce((a, b) => (b[0] < a[0] ? b : a));
  return { ...band, tier: i, x: x * 100, y: y * 100 };
}).reverse();

const STATS = [
  ["commits", "Commits"],
  ["prs", "Pull requests"],
  ["reviews", "Reviews"],
  ["streak", "Day streak"],
  ["level", "Level"],
  ["xp", "XP"],
];

const vars = (values: Record<string, string | number>) =>
  values as CSSProperties;

function Flag({
  at,
  className,
  title,
  fighter,
}: {
  at: number;
  className: string;
  title: string;
  fighter: Fighter;
}) {
  return (
    <button
      type="button"
      className={`${css.flag} ${className}`}
      data-flag={at}
      data-solid=""
    >
      <span className={css.card}>
        <i
          className={css.face}
          style={{ backgroundImage: `url("${face(fighter.avatar, 80)}")` }}
        />
        <span>
          <b>{title}</b>
          <small>{`${nth(at + 1)}, ${fighter.score} points`}</small>
        </span>
      </span>
    </button>
  );
}

/**
 * The duel page's first screen: everyone on the leaderboard as a pyramid of
 * pillars. Point at one to see who it is, click it for their card, and fight
 * them right there or on a page of its own.
 */
export default function Arena({
  rows,
  viewer,
  opponent,
  typed,
  title,
  children,
}: {
  /** Everyone on the board, best first. */
  rows: Row[];
  /** The signed-in player's GitHub name. */
  viewer: string | null;
  /** Player 2, from a "Duel @someone" link. */
  opponent: string;
  /** Names sent without the page's script that don't make a duel. */
  typed?: { left: string; right: string; error: string };
  title: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const root = useRef<HTMLElement>(null);
  const scene = useRef<Scene | null>(null);
  // By content: when Next refreshes the page the rows are new objects, and the
  // scene would start over and shut an open card.
  const board = useMemo(() => JSON.stringify(rows), [rows]);
  const fighters = useMemo(
    () => (JSON.parse(board) as Row[]).map(fromRow),
    [board]
  );
  const me = viewer ? indexOf(fighters, viewer) : -1;

  useEffect(() => {
    const running = runScene(root.current!, fighters, me, (path) =>
      router.push(path)
    );
    scene.current = running;
    running.mark(indexOf(fighters, opponent));
    return () => {
      running.stop();
      scene.current = null;
    };
  }, [fighters, me, opponent, router]);

  return (
    <section ref={root} className={css.hero} aria-labelledby="duel-title">
      <div className={css.scene} data-scene>
        <div className={css.field3d} data-field aria-hidden="true" />
        <noscript>
          {/* eslint-disable-next-line @next/next/no-img-element -- only without JavaScript */}
          <img src="/assets/duel/wide.avif" alt="" className={css.still} />
        </noscript>
        <p className={css.mark} data-mark aria-hidden="true">
          1,000
        </p>
        {fighters[0] && (
          <Flag
            at={0}
            className={css.first}
            title={me === 0 ? "You" : fighters[0].name}
            fighter={fighters[0]}
          />
        )}
        {me > 0 && me < wide.tops.length && (
          <Flag
            at={me}
            className={css.you}
            title="You"
            fighter={fighters[me]}
          />
        )}
        <div className={`${css.flag} ${css.over}`} data-over aria-hidden="true">
          <span className={css.card}>
            <i className={css.face} data-over-face />
            <span>
              <b data-over-name />
              <small data-over-note />
            </span>
          </span>
        </div>
        <ul className={css.tiers} aria-label="Tiers, best first" data-solid="">
          {LABELS.map(({ key, name, from, tier, x, y }, i) => (
            <li
              key={key}
              style={vars({
                "--x": x.toFixed(2),
                "--y": y.toFixed(2),
                "--turn": 5 - i,
              })}
            >
              <button
                type="button"
                data-tier={key}
                title={`${from} points and up`}
              >
                {name}{" "}
                <span>
                  {fighters.filter((f) => f.tier === tier).length}
                  <span className="sr-only"> developers</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className={css.copy} data-solid="">
        <h1 id="duel-title">{title}</h1>
        <p className={css.lead}>{children}</p>
        <DuelForm
          key={opponent}
          fighters={fighters}
          defaultLeft={typed?.left ?? viewer ?? ""}
          defaultRight={typed?.right ?? opponent}
          defaultError={typed?.error ?? null}
          onName={(side, index) => {
            if (side === "left") scene.current?.setMe(index);
            scene.current?.mark(index);
          }}
          go={(path) => router.push(path)}
        />
      </div>

      <Card />
    </section>
  );
}

/** Filled in by card.ts. The block of a pillar flies in as the portrait. */
function Card() {
  return (
    <dialog className={css.dialog} aria-labelledby="fighter-name">
      <div className={css.sheet} data-sheet tabIndex={-1} autoFocus>
        <button
          className={css.close}
          type="button"
          data-close
          aria-label="Close"
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path
              d="M3 3l10 10M13 3L3 13"
              stroke="currentColor"
              strokeWidth="2"
            />
          </svg>
        </button>
        <header>
          <h2 id="fighter-name" data-name />
          <p data-rank />
        </header>

        <div className={css.score}>
          <p>
            <b data-score>0</b> <span data-gap />
          </p>
          <div className={css.bar} aria-hidden="true">
            <i data-bar />
          </div>
        </div>

        <div data-stats>
          <dl>
            {STATS.map(([key, name]) => (
              <div key={key}>
                <dt>{name}</dt>
                <dd data-stat={key}>0</dd>
              </div>
            ))}
          </dl>
          <div className={css.actions}>
            <button className={css.main} type="button" data-duel>
              Duel
            </button>
            <a data-profile>Full profile</a>
            <a data-github>GitHub</a>
            <button type="button" data-copy>
              Copy duel link
            </button>
          </div>
        </div>

        <form className={css.ask} data-ask hidden noValidate>
          <label htmlFor="fighter-ask" data-ask-title>
            Who is fighting?
          </label>
          <input
            id="fighter-ask"
            data-ask-name
            placeholder="Your GitHub username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          <p className={css.error} data-ask-error role="alert" />
          <div className={css.actions}>
            <button className={css.main} type="submit">
              Fight
            </button>
            <button type="button" data-cancel>
              Back to stats
            </button>
          </div>
        </form>

        <div data-fight hidden>
          <p className={css.quick}>
            Quick duel: 5 of the 8 rounds, from the leaderboard
          </p>
          <div className={css.sides}>
            <p>
              <i className={css.face} data-my-face />
              <b data-my-name />
            </p>
            <p className={css.tally}>
              <span data-mine>0</span> : <span data-theirs>0</span>
            </p>
            <p>
              <b data-their-name />
              <i className={css.face} data-their-face />
            </p>
          </div>
          <ol className={css.rounds} data-rounds />
          <p className={css.verdict} data-verdict role="status" />
          <div className={`${css.actions} ${css.row}`}>
            <a className={css.main} data-full>
              See all 8 rounds
            </a>
            <button type="button" data-again>
              Replay
            </button>
            <button type="button" data-back>
              Back
            </button>
          </div>
        </div>

        <nav aria-label="Neighbours in the ranking">
          <button type="button" data-up>
            <span aria-hidden="true">↑</span>
            <span>
              <small />
              <b />
            </span>
          </button>
          <button type="button" data-down>
            <span>
              <small />
              <b />
            </span>
            <span aria-hidden="true">↓</span>
          </button>
        </nav>
      </div>

      <div className={css.slot} data-slot aria-hidden="true">
        <div className={css.fly} data-fly>
          <div className={css.cube} data-cube>
            <i className={`${css.side} ${css.front}`} data-side />
            <i className={`${css.side} ${css.right}`} data-side />
            <i className={`${css.side} ${css.back}`} data-side />
            <i className={`${css.side} ${css.left}`} data-side />
            <i className={css.top} />
            <i className={css.base} />
          </div>
        </div>
      </div>
    </dialog>
  );
}
