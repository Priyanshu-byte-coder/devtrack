import type { CSSProperties } from "react";
import { GitFork, Star } from "lucide-react";
import type { PinnedRepoDetails } from "@/lib/pinned-repos";
import RepoRows from "./RepoRows";

/** 30 days of commits as a row of tiny bars. */
function Spark({ counts }: { counts: number[] }) {
  const max = Math.max(1, ...counts);
  return (
    <span
      className="pf-spark"
      role="img"
      aria-label={`Commits per day over the last ${counts.length} days`}
    >
      {counts.map((count, i) => (
        <i key={i} style={{ "--h": count / max } as CSSProperties} />
      ))}
    </span>
  );
}

/** The repositories a member pinned to their profile. */
export default function Spotlight({ repos }: { repos: PinnedRepoDetails[] }) {
  return (
    <section className="nd-section" aria-labelledby="spotlight-heading">
      <h2 id="spotlight-heading" className="nd-h2">
        Spotlight
      </h2>
      <RepoRows
        unit="commit"
        repos={repos.map((repo) => {
          // Empty when the member hides their contributions.
          const counts = repo.sparkline ?? [];
          return {
            name: repo.name.split("/")[1] ?? repo.name,
            owner: repo.name.split("/")[0],
            url: repo.url,
            description: repo.description,
            language: repo.primaryLanguage?.name,
            count: counts.length
              ? counts.reduce((sum, n) => sum + n, 0)
              : undefined,
            extra: (
              <>
                <span>
                  <Star size={16} aria-hidden="true" />
                  {repo.stargazerCount.toLocaleString("en-US")}
                  <span className="sr-only"> stars</span>
                </span>
                <span>
                  <GitFork size={16} aria-hidden="true" />
                  {repo.forkCount.toLocaleString("en-US")}
                  <span className="sr-only"> forks</span>
                </span>
                {counts.length > 0 && <Spark counts={counts} />}
              </>
            ),
          };
        })}
      />
    </section>
  );
}
