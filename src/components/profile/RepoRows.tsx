import type { CSSProperties, ReactNode } from "react";

export interface RepoRow {
  name: string;
  owner?: string;
  url: string;
  description?: string | null;
  language?: string | null;
  /** The number the list is ranked by; left out when it's hidden. */
  count?: number;
  /** Under the name: stars, forks, a small chart. */
  extra?: ReactNode;
}

/** Repositories as lanes: the longer the lane, the bigger the number. */
export default function RepoRows({
  repos,
  unit,
}: {
  repos: RepoRow[];
  /** What `count` counts, in the singular. */
  unit: string;
}) {
  const max = Math.max(1, ...repos.map((repo) => repo.count ?? 0));
  return (
    <ol className="pf-repos">
      {repos.map((repo) => (
        <li
          key={repo.url}
          style={
            repo.count === undefined
              ? undefined
              : ({ "--lane": repo.count / max } as CSSProperties)
          }
        >
          <div>
            <h3>
              <a href={repo.url} target="_blank" rel="noopener noreferrer">
                {repo.name}
              </a>
            </h3>
            {repo.description && <p>{repo.description}</p>}
            {(repo.owner || repo.language || repo.extra) && (
              <p className="pf-repos__meta">
                {repo.owner && <span>by {repo.owner}</span>}
                {repo.language && <span>{repo.language}</span>}
                {repo.extra}
              </p>
            )}
          </div>
          {repo.count !== undefined && (
            <p className="pf-repos__count">
              <b>{repo.count.toLocaleString("en-US")}</b> {unit}
              {repo.count === 1 ? "" : "s"}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
