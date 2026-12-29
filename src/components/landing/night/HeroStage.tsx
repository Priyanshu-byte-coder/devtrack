"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
  type Ref,
} from "react";
import Link from "@/components/Link";
import { BANDS } from "@/components/compare/arena/fighters";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";
import { TIERS, type Tier } from "@/lib/gamification/scoring";
import type { ScorePreview } from "@/lib/score-preview";
import css from "./landing.module.css";

type State =
  | { kind: "idle" }
  | { kind: "loading"; login: string }
  | { kind: "result"; preview: ScorePreview }
  | { kind: "error"; message: string };

const ERRORS: Record<string, string> = {
  "not-found":
    "No public GitHub user by that name (or their profile is private).",
  busy: "GitHub is busy for a moment. Try again in a minute.",
  "slow-down": "Easy, speedrunner. Try again in a minute.",
  invalid: "That isn't a valid GitHub username.",
};

const fmt = new Intl.NumberFormat("en-US");

/** A tier's band (name and light), or none for an unknown tier. */
const bandOf = (tier: string | null) => {
  const i = TIERS.indexOf(tier as Tier);
  return i < 0 ? null : BANDS[i];
};

/**
 * The hero, and its playable part. Type any GitHub username and that
 * player's card comes up in front of the pyramid: estimated rank, tier, level
 * and streak, with a nudge to claim it or start a duel. Nobody has to sign up
 * to get the payoff.
 */
export default function HeroStage({
  intro,
  actions,
  scene,
}: {
  /** Headline and copy, rendered on the server. */
  intro: ReactNode;
  /** Sign-in and the other ways in, under the lookup. */
  actions?: ReactNode;
  /** The pyramid behind it all. */
  scene?: ReactNode;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [value, setValue] = useState("");
  const inputId = useId();
  const hintId = useId();
  const request = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLElement>(null);

  // On a phone the card comes under the form: bring it into view.
  const showing = state.kind === "loading" || state.kind === "result";
  useEffect(() => {
    const box = card.current;
    if (!showing || !box || window.innerWidth > 900) return;
    const { top, bottom } = box.getBoundingClientRect();
    if (top >= 0 && bottom <= window.innerHeight) return;
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    box.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "nearest",
    });
  }, [showing, state]);

  async function play(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const login = parseGitHubLookup(value);
    if (!login) {
      setState({ kind: "error", message: ERRORS.invalid });
      return;
    }
    const id = ++request.current;
    setState({ kind: "loading", login });
    try {
      const res = await fetch(
        `/api/score-preview?user=${encodeURIComponent(login)}`
      );
      const body = (await res.json()) as ScorePreview & { error?: string };
      if (id !== request.current) return;
      if (!res.ok || body.error) {
        setState({
          kind: "error",
          message:
            ERRORS[body.error ?? ""] ?? "Something went wrong. Try again.",
        });
        return;
      }
      setState({ kind: "result", preview: body });
    } catch {
      if (id === request.current) {
        setState({
          kind: "error",
          message: "Couldn't reach DevTrack. Try again.",
        });
      }
    }
  }

  const again = () => {
    request.current++;
    setState({ kind: "idle" });
    input.current?.focus();
    input.current?.select();
  };

  const error = state.kind === "error";

  return (
    <section
      aria-labelledby="hero-heading"
      className={css.hero}
      data-open={showing || undefined}
    >
      {scene}

      <div className={css.copy}>
        {intro}

        <form onSubmit={play} role="search" className={css.form}>
          <label htmlFor={inputId}>Where would you rank?</label>
          <div className={css.bar} data-error={error || undefined}>
            <span aria-hidden="true" className={css.at}>
              @
            </span>
            <input
              ref={input}
              id={inputId}
              name="login"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="any GitHub username"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={hintId}
              aria-invalid={error || undefined}
            />
            <button
              type="submit"
              className={css.go}
              disabled={state.kind === "loading"}
            >
              See rank
            </button>
          </div>
          <p
            id={hintId}
            role={error ? "alert" : undefined}
            className={error ? css.error : css.hint}
          >
            {error
              ? state.message
              : "Try yours, a friend's, or torvalds. No sign-up."}
          </p>
        </form>

        {actions && <div className={css.actions}>{actions}</div>}
      </div>

      <div aria-live="polite" className={css.result}>
        {state.kind === "result" ? (
          <ResultCard
            key={state.preview.login}
            boxRef={card}
            preview={state.preview}
            onAgain={again}
          />
        ) : state.kind === "loading" ? (
          <div
            ref={card as Ref<HTMLDivElement>}
            className={css.card}
            aria-busy="true"
          >
            <div className={css.scan}>
              <p className={css.kicker}>Scanning</p>
              <p className={css.login}>@{state.login}</p>
              <div className={css.sweep} aria-hidden="true" />
              <p className={css.hint}>Reading a year of GitHub activity…</p>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function ResultCard({
  preview,
  onAgain,
  boxRef,
}: {
  preview: ScorePreview;
  onAgain: () => void;
  boxRef: Ref<HTMLElement>;
}) {
  const band = bandOf(preview.tier);
  const login = preview.login.toLowerCase();
  return (
    <section
      ref={boxRef}
      aria-label={`@${preview.login}'s score`}
      className={css.card}
      style={band ? ({ "--c": band.color } as CSSProperties) : undefined}
    >
      <div className={css.who}>
        <i
          className={css.face}
          style={{
            backgroundImage: `url("https://avatars.githubusercontent.com/${encodeURIComponent(preview.login)}?s=128")`,
          }}
        />
        <div>
          <p className={css.kicker}>
            {preview.member ? "DevTrack player" : "Not on DevTrack yet"}
          </p>
          <p className={css.login}>@{preview.login}</p>
          {preview.name && <p className={css.name}>{preview.name}</p>}
        </div>
      </div>

      <div className={css.rank}>
        {preview.rank !== null ? (
          <>
            <p className={css.kicker}>
              {preview.rankEstimated ? "Would rank" : "Global rank"}
            </p>
            <p className={css.rankNumber}>
              {preview.rankEstimated ? "~" : ""}#{fmt.format(preview.rank)}
            </p>
            {preview.players > 0 && (
              <p className={css.hint}>
                of {fmt.format(preview.players)} players worldwide
              </p>
            )}
          </>
        ) : (
          <p className={css.title}>Not on the leaderboard</p>
        )}
      </div>

      <dl className={css.facts}>
        {band && (
          <div>
            <dt>Tier</dt>
            <dd>
              <span
                className={css.chip}
                style={{ "--c": band.color } as CSSProperties}
              >
                {band.name}
              </span>
            </dd>
          </div>
        )}
        <div>
          <dt>Level</dt>
          <dd>{preview.level}</dd>
        </div>
        {preview.streak !== null && (
          <div>
            <dt>Streak</dt>
            <dd>
              {fmt.format(preview.streak)}{" "}
              {preview.streak === 1 ? "day" : "days"}
            </dd>
          </div>
        )}
        {preview.contributions !== null && (
          <div>
            <dt>Contributions this year</dt>
            <dd>{fmt.format(preview.contributions)}</dd>
          </div>
        )}
      </dl>

      <div className={css.cardActions}>
        {!preview.member && (
          <Link
            href={`/claim?login=${encodeURIComponent(login)}`}
            rel="nofollow"
            className={css.primary}
          >
            Is this you? Claim it
          </Link>
        )}
        <Link
          href={`/u/${login}`}
          className={preview.member ? css.primary : css.button}
        >
          Full profile
        </Link>
        <Link
          href={`/compare?vs=${encodeURIComponent(login)}`}
          rel="nofollow"
          className={css.button}
        >
          Challenge
        </Link>
      </div>
      <button type="button" onClick={onAgain} className={css.again}>
        Look up someone else
      </button>
    </section>
  );
}
