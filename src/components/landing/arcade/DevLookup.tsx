"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";

/**
 * "Look up any developer": opens /u/<login>, which works for anyone on
 * GitHub, signed up or not. The cheapest way to try DevTrack.
 */
export default function DevLookup({ className = "" }: { className?: string }) {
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
    <form onSubmit={submit} className={className} role="search">
      <label htmlFor={inputId} className="nd-h3">
        Look up any developer
      </label>
      <div className="nd-field mt-3.5">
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
          Go
        </button>
      </div>
      <p
        id={hintId}
        role={error ? "alert" : undefined}
        data-error={error ? "" : undefined}
        className="nd-note mt-2.5"
      >
        {error ?? "No sign-up needed: see their streak, stats and rank."}
      </p>
    </form>
  );
}
