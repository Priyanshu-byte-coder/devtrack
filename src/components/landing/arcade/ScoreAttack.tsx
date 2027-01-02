"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";
import { INVALID_LOGIN } from "@/lib/score-preview";
import { SCORE_EVENT } from "./types";

/**
 * The hero's playable part. Type any GitHub username and go straight to that
 * player's public profile (/u/<login>), which works for anyone on GitHub,
 * signed up or not. Nobody has to sign up to get the payoff.
 */
export default function HeroStage({
  heading,
  links,
}: {
  heading: ReactNode;
  links: ReactNode;
}) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const inputId = useId();
  const hintId = useId();
  const login = parseGitHubLookup(value);
  const error = submitted && !login ? INVALID_LOGIN : null;
  function play(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!login) {
      setSubmitted(true);
      setOpening(null);
      return;
    }

    setSubmitted(false);
    setOpening(login);

    // Bit hops while the profile loads.
    window.dispatchEvent(new Event(SCORE_EVENT));
    router.push(`/u/${login.toLowerCase()}`);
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
            id={inputId}
            name="login"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="GitHub username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={hintId}
            aria-invalid={error ? true : undefined}
          />
          <button type="submit" className="nd-btn nd-btn-cyan">
            See score
          </button>
        </div>
        <p
          id={hintId}
          role={error ? "alert" : "status"}
          className="nd-note mt-3"
          data-error={error ? true : undefined}
        >
          {error ?? (opening ? `Opening @${opening}'s profile…` : null)}
        </p>
      </form>
      {links}
    </>
  );
}
