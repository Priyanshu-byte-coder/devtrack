/**
 * Language shares weighted by the user's own commits.
 *
 * GitHub's /languages reports bytes for a whole repository: everyone's code,
 * over its whole history. Adding those bytes up across repositories ranks
 * languages by how big the repositories are, so one commit to a 140 MB
 * repository outweighs a year of commits to a 20 KB one. Here each
 * repository's commits are split across its languages by byte share, and the
 * commits are added up instead.
 */

export interface RepoLanguages {
  /** The user's commits to the repository in the period. */
  commits: number;
  /** Bytes per language for the whole repository, as GitHub reports them. */
  languages: Record<string, number>;
}

export interface LanguageShare {
  name: string;
  /** Bytes of the language across the repositories that were counted. */
  bytes: number;
  /** Share of the user's commits, 0-100, rounded to one decimal. */
  percentage: number;
}

export function languageSharesByCommits(
  repos: readonly RepoLanguages[]
): LanguageShare[] {
  // Maps rather than objects: a language name is untrusted input and could be
  // "constructor" or "__proto__".
  const commits = new Map<string, number>();
  const bytes = new Map<string, number>();

  for (const repo of repos) {
    const sizes = Object.entries(repo.languages).filter(
      ([, size]) => typeof size === "number" && size > 0
    );
    const repoBytes = sizes.reduce((sum, [, size]) => sum + size, 0);
    if (!(repo.commits > 0) || repoBytes === 0) continue;

    for (const [name, size] of sizes) {
      commits.set(
        name,
        (commits.get(name) ?? 0) + (repo.commits * size) / repoBytes
      );
      bytes.set(name, (bytes.get(name) ?? 0) + size);
    }
  }

  const total = [...commits.values()].reduce((sum, value) => sum + value, 0);
  if (total === 0) return [];

  return [...commits]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([name, value]) => ({
      name,
      bytes: bytes.get(name) ?? 0,
      percentage: Math.round((value / total) * 1000) / 10,
    }));
}
