type Days = Record<string, number>;

/**
 * Answers each contributionsCollection in `query` that asks for commits by
 * repository, with GitHub's limits: only days inside the collection's dates,
 * the `maxRepositories` repositories with the most commits, and the newest
 * 100 days of each.
 */
export function commitCollections(
  query: string,
  variables: Record<string, unknown>,
  repos: Record<string, Days>
) {
  const collections =
    /(\w+): contributionsCollection\(([^)]*)\)\s*\{(?:(?!contributionsCollection)[^])*?commitContributionsByRepository\(maxRepositories: (\d+)\)/g;
  return Object.fromEntries(
    [...query.matchAll(collections)].map(([, alias, args, max]) => {
      const date = (name: string) => {
        const value = args.match(new RegExp(`\\b${name}: (\\S+?)(?:,|$)`))?.[1];
        return value?.startsWith("$")
          ? String(variables[value.slice(1)])
          : value?.replaceAll('"', "");
      };
      const from = date("from")!.slice(0, 10);
      const to = (date("to") ?? new Date().toISOString()).slice(0, 10);
      const byRepository = Object.entries(repos)
        .map(([nameWithOwner, commits]) => {
          const days = Object.entries(commits)
            .filter(([day]) => day >= from && day <= to)
            .sort(([a], [b]) => b.localeCompare(a));
          return {
            repository: { nameWithOwner },
            contributions: {
              totalCount: days.reduce((sum, [, count]) => sum + count, 0),
              nodes: days.slice(0, 100).map(([day, commitCount]) => ({
                occurredAt: `${day}T08:00:00Z`,
                commitCount,
              })),
            },
          };
        })
        .filter((repo) => repo.contributions.totalCount > 0)
        .sort((a, b) => b.contributions.totalCount - a.contributions.totalCount)
        .slice(0, Number(max));
      return [alias, { commitContributionsByRepository: byRepository }];
    })
  );
}
