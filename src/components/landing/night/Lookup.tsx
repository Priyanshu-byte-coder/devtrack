"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";
import css from "./landing.module.css";

/**
 * "Look up any developer": opens /u/<login>, which works for anyone on
 * GitHub, signed up or not. The cheapest way to try DevTrack.
 */
export default function Lookup() {
  const router = useRouter();
  const inputId = useId();
  const hintId = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const login = parseGitHubLookup(value);
    if (!login) {
      setError("That isn't a valid GitHub username.");
      return;
    }
    setError(null);
    router.push(`/u/${login.toLowerCase()}`);
  };

  return (
    <form onSubmit={submit} className={css.form} role="search">
      <label htmlFor={inputId}>Look up any developer</label>
      <div className={css.bar} data-error={error ? "" : undefined}>
        <span aria-hidden="true" className={css.at}>
          @
        </span>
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
        <button type="submit" className={css.go}>
          Go
        </button>
      </div>
      <p
        id={hintId}
        role={error ? "alert" : undefined}
        className={error ? css.error : css.hint}
      >
        {error ??
          "No sign-up needed: see anyone's streak, stats and where they'd rank."}
      </p>
    </form>
  );
}
