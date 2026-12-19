"use client";

import { useSession } from "next-auth/react";
import CopyGuideCode from "@/components/guides/CopyGuideCode";

const SITE = "https://devtrack.live";

export default function ReadmeGuideBody() {
  const { data: session } = useSession();
  const login =
    typeof session?.githubLogin === "string" ? session.githubLogin.trim() : "";
  const user = login ? encodeURIComponent(login) : "YOUR_LOGIN";

  const snippet = [
    `[![DevTrack rank](${SITE}/api/badge/rank?user=${user})](${SITE}/u/${user})`,
    `[![Coding streak](${SITE}/api/badge/streak-shield?user=${user})](${SITE}/u/${user})`,
    `[![Commits this month](${SITE}/api/badge/commits?user=${user})](${SITE}/u/${user})`,
  ].join("\n");

  return (
    <>
      {login ? (
        <p>
          Your GitHub username has been filled in. Copy this snippet into your
          profile README:
        </p>
      ) : (
        <p>
          Replace <code>YOUR_LOGIN</code> with your GitHub username, or{" "}
          <a href="/claim">sign in</a> to get your snippet filled in
          automatically.
        </p>
      )}
      <div className="my-4">
        <pre className="px-frame my-4 overflow-x-auto bg-[var(--card)] p-4 font-mono text-xs leading-6 text-[var(--card-foreground)]">
          <code>{snippet}</code>
        </pre>
        {login && <CopyGuideCode value={snippet} />}
      </div>
    </>
  );
}
