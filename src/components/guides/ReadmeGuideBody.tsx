"use client";

import { useId, useState } from "react";
import { useSession } from "next-auth/react";
import CopyGuideCode from "@/components/guides/CopyGuideCode";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";
import { signInHref } from "@/lib/sign-in-href";

const SITE = "https://devtrack.live";

export default function ReadmeGuideBody() {
  const { data: session } = useSession();
  const inputId = useId();
  const own =
    typeof session?.githubLogin === "string" ? session.githubLogin.trim() : "";
  // Until something is typed, the signed-in player's own name.
  const [typed, setTyped] = useState<string | null>(null);
  const login = typed === null ? own : parseGitHubLookup(typed);
  const user = login ? encodeURIComponent(login) : "YOUR_LOGIN";

  const snippet = [
    `[![DevTrack rank](${SITE}/api/badge/rank?user=${user})](${SITE}/u/${user})`,
    `[![Coding streak](${SITE}/api/badge/streak-shield?user=${user})](${SITE}/u/${user})`,
    `[![Commits this month](${SITE}/api/badge/commits?user=${user})](${SITE}/u/${user})`,
  ].join("\n");

  return (
    <>
      <div className="gd-you">
        <label htmlFor={inputId}>Your GitHub username</label>
        <div className="nd-field">
          <input
            id={inputId}
            value={typed ?? own}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="GitHub username"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={Boolean(typed?.trim() && !login) || undefined}
          />
        </div>
        {!own && (
          <p>
            Not on DevTrack yet?{" "}
            <a href={signInHref("/guides/github-stats-readme")} rel="nofollow">
              Sign in with GitHub
            </a>{" "}
            so the badges have your numbers.
          </p>
        )}
      </div>
      <pre>
        <code>{snippet}</code>
      </pre>
      {login && <CopyGuideCode value={snippet} />}
    </>
  );
}
