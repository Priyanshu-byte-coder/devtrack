"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";

/**
 * The reader's own row, right under the podium. The CDN keeps one copy of
 * the page for everyone, so it asks for a name instead of knowing one.
 */
export default function YouRow() {
  const router = useRouter();
  const inputId = useId();
  const errorId = useId();
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const login = parseGitHubLookup(value);
    setInvalid(!login);
    if (login) router.push(`/u/${login.toLowerCase()}`);
  };

  return (
    <form onSubmit={submit} className="tp-you">
      <span className="tp-you__rank" aria-hidden="true">
        ?
      </span>
      <label htmlFor={inputId}>And you?</label>
      <div className="tp-you__ask">
        <div className="nd-field">
          <input
            id={inputId}
            name="login"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="GitHub username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={invalid ? errorId : undefined}
            aria-invalid={invalid || undefined}
          />
          <button type="submit" className="nd-btn">
            See my tier
          </button>
        </div>
        {invalid && (
          <p id={errorId} role="alert" data-error="" className="nd-note">
            That isn&apos;t a valid GitHub username.
          </p>
        )}
      </div>
    </form>
  );
}
