"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import Link from "@/components/Link";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";
import type { Tier } from "@/lib/gamification/scoring";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import {
  INVALID_LOGIN,
  fetchScorePreview,
  type ScorePreview,
} from "@/lib/score-preview";
import { dropGuest } from "./stagePlayers";

type State =
  | { kind: "idle" }
  | { kind: "loading"; login: string }
  | { kind: "result"; preview: ScorePreview }
  | { kind: "error"; message: string };

const avatar = (login: string) =>
  `https://avatars.githubusercontent.com/${encodeURIComponent(login)}?s=144`;

/** Type a GitHub username and that player drops onto their tier's steps. */
export default function DropIn() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [value, setValue] = useState("");
  const id = useId();
  const request = useRef(0);

  async function drop(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = ++request.current;
    const login = parseGitHubLookup(value);
    if (!login) {
      setState({ kind: "error", message: INVALID_LOGIN });
      return;
    }
    setState({ kind: "loading", login });
    try {
      const preview = await fetchScorePreview(login);
      if (current !== request.current) return;
      setState({ kind: "result", preview });
      dropGuest({
        username: preview.login,
        avatarUrl: avatar(preview.login),
        tier: preview.tier as Tier | null,
        rank: preview.rank,
      });
    } catch (error) {
      if (current !== request.current) return;
      setState({ kind: "error", message: (error as Error).message });
    }
  }

  return (
    <div className="lb-drop">
      <form onSubmit={drop}>
        <label htmlFor={id} className="sr-only">
          GitHub username
        </label>
        <div className="nd-field">
          <input
            id={id}
            name="login"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="GitHub username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          <button
            type="submit"
            className="nd-btn nd-btn-cyan"
            disabled={state.kind === "loading"}
          >
            Drop in
          </button>
        </div>
      </form>
      <div role={state.kind === "error" ? "alert" : "status"}>
        {state.kind === "loading" && (
          <p className="nd-note">Finding @{state.login}…</p>
        )}
        {state.kind === "error" && (
          <p className="nd-note" data-error>
            {state.message}
          </p>
        )}
        {state.kind === "result" && <Landed preview={state.preview} />}
      </div>
    </div>
  );
}

function Landed({ preview }: { preview: ScorePreview }) {
  const { login, member, level, rank, rankEstimated } = preview;
  const tier = preview.tier as Tier | null;
  return (
    <div className="lb-landed" data-tier={tier ?? undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
      <img src={avatar(login)} alt="" width={72} height={72} />
      <p>
        <Link href={`/u/${login.toLowerCase()}`}>{login}</Link>
        <span>
          {tier
            ? `${TIER_STYLE[tier].label}, level ${level}`
            : `Level ${level}`}
        </span>
      </p>
      {rank !== null ? (
        <b>
          {rankEstimated ? "~" : ""}#{rank}
        </b>
      ) : member ? (
        <span>Unranked</span>
      ) : (
        <Link
          href={`/claim?login=${encodeURIComponent(login.toLowerCase())}`}
          rel="nofollow"
          className="lb-landed__claim"
        >
          Join free with GitHub
        </Link>
      )}
    </div>
  );
}
