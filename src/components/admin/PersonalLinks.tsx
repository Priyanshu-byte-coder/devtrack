"use client";

import { useState } from "react";
import { isValidGitHubUsername } from "@/lib/validate-github-username";
import CopyButton from "./CopyButton";

/** Links that credit a member. Nothing to create: they work for everyone. */
export default function PersonalLinks({
  origin,
  login: own,
}: {
  origin: string;
  login: string;
}) {
  const [typed, setTyped] = useState(own);
  const login = typed.trim().replace(/^@/, "").toLowerCase();
  const links = [
    { label: "Home page", url: `${origin}/?ref=${login}` },
    { label: "Their profile", url: `${origin}/u/${login}` },
  ];
  return (
    <div className="adm-personal">
      <div className="adm-field">
        <label htmlFor="personal-login">GitHub username</label>
        <input
          id="personal-login"
          className="adm-input"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          maxLength={40}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
      </div>
      {isValidGitHubUsername(login) ? (
        <ul>
          {links.map(({ label, url }) => (
            <li key={label}>
              <span>
                {label}
                <b className="adm-url">{url}</b>
              </span>
              <CopyButton text={url} label="Copy" of={label} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="adm-note">Type a GitHub username to see their links.</p>
      )}
    </div>
  );
}
