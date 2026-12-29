"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";
import s from "./site.module.css";

/**
 * "Look up any developer" in the phone menu: opens /u/<login>, which works
 * for anyone on GitHub. The night version of landing/arcade/DevLookup.
 */
export default function SiteLookup() {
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
    <form onSubmit={submit} className={s.lookup} role="search">
      <label htmlFor={inputId} className={s.lookupLabel}>
        Look up any developer
      </label>
      <div className={s.lookupRow}>
        <div className={s.lookupField}>
          <span aria-hidden="true" className={s.lookupAt}>
            @
          </span>
          <input
            id={inputId}
            name="login"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="github-username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={hintId}
            aria-invalid={error ? true : undefined}
            className={s.lookupInput}
          />
        </div>
        <button type="submit" className={`${s.btn} ${s.lookupGo}`}>
          Go
        </button>
      </div>
      <p
        id={hintId}
        role={error ? "alert" : undefined}
        className={s.lookupHint}
      >
        {error ??
          "No sign-up needed: see anyone's streak, stats and where they'd rank."}
      </p>
    </form>
  );
}
