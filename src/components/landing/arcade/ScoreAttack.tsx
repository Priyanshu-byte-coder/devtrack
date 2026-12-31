"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import Link from "@/components/Link";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import type { Tier } from "@/lib/gamification/scoring";
import {
  INVALID_LOGIN,
  fetchScorePreview,
  type ScorePreview,
} from "@/lib/score-preview";
import { SCORE_EVENT } from "./types";

type State =
  | { kind: "idle" }
  | { kind: "loading"; login: string }
  | { kind: "result"; preview: ScorePreview }
  | { kind: "error"; message: string };

const fmt = new Intl.NumberFormat("en-US");

/**
 * The hero's playable part. Type any GitHub username and the headline makes
 * way for that player's card: rank, tier, level and streak, with a nudge to
 * claim it or start a duel. Nobody has to sign up to get the payoff.
 */
export default function HeroStage({
  heading,
  links,
}: {
  heading: ReactNode;
  links: ReactNode;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [value, setValue] = useState("");
  const inputId = useId();
  const hintId = useId();

  const request = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLElement>(null);

  // The form and the card replace each other: focus goes along, or it would
  // be back at the top of the page.
  const showsCard = state.kind === "result";
  const showedCard = useRef(false);
  useEffect(() => {
    if (showsCard === showedCard.current) return;
    showedCard.current = showsCard;
    (showsCard ? card : field).current?.focus({ preventScroll: true });
  }, [showsCard]);

  async function play(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const login = parseGitHubLookup(value);
    if (!login) {
      setState({ kind: "error", message: INVALID_LOGIN });
      return;
    }
    const id = ++request.current;
    setState({ kind: "loading", login });
    try {
      const preview = await fetchScorePreview(login);
      if (id !== request.current) return;
      setState({ kind: "result", preview });
      window.dispatchEvent(new Event(SCORE_EVENT));
    } catch (error) {
      if (id !== request.current) return;
      setState({ kind: "error", message: (error as Error).message });
    }
  }

  if (state.kind === "result") {
    return (
      <>
        <div className="sr-only">{heading}</div>
        <ResultCard
          cardRef={card}
          preview={state.preview}
          onReset={() => setState({ kind: "idle" })}
        />
      </>
    );
  }

  return (
    <>
      {heading}
      <form onSubmit={play} role="search">
        <label htmlFor={inputId} className="sr-only">
          GitHub username
        </label>
        <div className="nd-field">
          <input
            ref={field}
            id={inputId}
            name="login"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="GitHub username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={hintId}
          />
          <button
            type="submit"
            className="nd-btn nd-btn-cyan"
            disabled={state.kind === "loading"}
          >
            See score
          </button>
        </div>
        <p
          id={hintId}
          role={state.kind === "error" ? "alert" : "status"}
          className="nd-note mt-3"
          data-error={state.kind === "error" || undefined}
        >
          {state.kind === "error"
            ? state.message
            : state.kind === "loading"
              ? `Reading a year of @${state.login}'s GitHub activity…`
              : null}
        </p>
      </form>
      {links}
    </>
  );
}

function ResultCard({
  cardRef,
  preview,
  onReset,
}: {
  cardRef: RefObject<HTMLElement>;
  preview: ScorePreview;
  onReset: () => void;
}) {
  const tier = (preview.tier ?? null) as Tier | null;
  const login = preview.login.toLowerCase();
  const players = fmt.format(preview.players);
  const stats: Array<{ label: string; value: string }> = [
    { label: "level", value: String(preview.level) },
    ...(preview.streak !== null
      ? [
          {
            label: "day streak",
            value: fmt.format(preview.streak),
          },
        ]
      : []),
    ...(preview.contributions !== null
      ? [
          {
            label: "contributions this year",
            value: fmt.format(preview.contributions),
          },
        ]
      : []),
  ];

  return (
    <section
      ref={cardRef}
      tabIndex={-1}
      aria-label={`@${preview.login}'s score`}
      className="lp-result outline-none"
    >
      <div className="lp-result__who">
        {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
        <img
          src={`https://avatars.githubusercontent.com/${encodeURIComponent(preview.login)}?s=128`}
          alt=""
          width={64}
          height={64}
        />
        <p>
          <b>@{preview.login}</b>
          <span>
            {preview.name ??
              (preview.member ? "DevTrack player" : "Not on DevTrack yet")}
          </span>
        </p>
        {tier && (
          <span
            className="lp-result__tier"
            style={{
              color: `oklch(from ${TIER_STYLE[tier].accent} min(l, var(--text-l)) c h)`,
            }}
          >
            {TIER_STYLE[tier].label}
          </span>
        )}
      </div>

      <div role="status">
        <p className="lp-result__rank">
          {preview.rank !== null ? (
            <>
              {preview.rankEstimated ? "~" : ""}#{fmt.format(preview.rank)}
            </>
          ) : preview.member ? (
            "Unranked"
          ) : (
            "Locked"
          )}
        </p>
        <p>
          {preview.rank !== null
            ? preview.players > 0
              ? `${preview.rankEstimated ? "Would rank here" : "Global rank"} among ${players} players.`
              : "Global rank."
            : preview.member
              ? "This player isn't on the leaderboard."
              : // Not on DevTrack yet: the rank is what signing up unlocks.
                `Sign in with GitHub to see where you rank${preview.players > 0 ? ` among ${players} players` : ""}.`}
        </p>
      </div>

      <ul className="lp-stats">
        {stats.map((stat) => (
          <li key={stat.label}>
            <b>{stat.value}</b>
            {stat.label}
          </li>
        ))}
      </ul>

      <div>
        <p className="nd-h3 mb-3">
          {preview.member ? "How do you compare?" : "Is this you?"}
        </p>
        <div className="lp-row">
          {!preview.member && (
            <Link
              href={`/claim?login=${encodeURIComponent(login)}`}
              rel="nofollow"
              className="nd-btn"
            >
              Sign in to see your rank
            </Link>
          )}
          <Link
            href={`/u/${login}`}
            className={preview.member ? "nd-btn" : "nd-btn nd-btn-alt"}
          >
            Full profile
          </Link>
          <Link
            href={`/compare?vs=${encodeURIComponent(login)}`}
            rel="nofollow"
            className="nd-btn nd-btn-alt"
          >
            Challenge
          </Link>
        </div>
      </div>
      <button type="button" onClick={onReset} className="lp-plain">
        Look up someone else
      </button>
    </section>
  );
}
