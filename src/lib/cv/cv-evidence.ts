/**
 * cv-evidence.ts
 *
 * Explains a resume bullet: which repository it is about, where each number in
 * it comes from, and the merged work behind it. Everything is read from the
 * analysis the resume was built from, so there are no AI or GitHub calls and
 * it is safe to run in the browser.
 *
 * @module cv-evidence
 */

import {
  buildBulletGroundingFacts,
  buildGroundingFacts,
  buildProjectGroundingFacts,
  covers,
  findNumberClaims,
  resolveRepo,
  type ClaimKind,
  type GroundingFacts,
  type NumberClaim,
} from "@/lib/cv/cv-grounding";
import type {
  ContributionClassification,
  RepositoryAnalysis,
} from "@/types/cv-types";

type Measure =
  | "prs"
  | "additions"
  | "deletions"
  | "linesChanged"
  | "netLines"
  | "avgPRSize"
  | "commits"
  | "reviews"
  | "repos"
  | "description";

/** One number in the user's data that a claim can trace back to. */
export interface EvidenceFigure {
  measure: Measure;
  value: number;
  /** owner/name of the repository it belongs to; null for the whole profile. */
  repository: string | null;
  /** What a `description` figure counts, e.g. "developer" or "percent". */
  unit?: string;
}

export interface NumberEvidence {
  /** The number as written in the bullet, e.g. "1.2K". */
  text: string;
  /** False when the analysis doesn't back the number. */
  supported: boolean;
  /**
   * The figure behind each value, in the order written: one for "12", two for
   * a pair such as "+420/-60". Empty when the number isn't supported.
   */
  sources: EvidenceFigure[];
}

export interface BulletEvidence {
  /**
   * - `matched`: `repo` is the bullet's repository
   * - `none`: a general bullet that names no repository
   * - `ambiguous`: a short name shared by several repositories
   * - `unknown`: a name that isn't in the analysis
   */
  repoStatus: "matched" | "none" | "ambiguous" | "unknown";
  repo: RepositoryAnalysis | null;
  /** In the order they appear in the bullet. */
  numbers: NumberEvidence[];
  /** Merged PR titles and commit subjects. Empty for older analyses. */
  highlights: string[];
}

const MEASURES: Record<ClaimKind, Measure[]> = {
  prs: ["prs"],
  lines: ["additions", "deletions", "linesChanged", "avgPRSize"],
  totalAdditions: ["additions"],
  totalDeletions: ["deletions"],
  netLines: ["netLines"],
  commits: ["commits"],
  reviews: ["reviews"],
  repos: ["repos"],
  other: ["description"],
};

/** The numbers a single repository can back. */
function repoFigures(
  repo: RepositoryAnalysis,
  profile: GroundingFacts
): EvidenceFigure[] {
  const { totalAdditions: added, totalDeletions: deleted } = repo;
  const repository = repo.nameWithOwner;
  return [
    { measure: "prs", value: repo.prsMerged, repository },
    { measure: "additions", value: added, repository },
    { measure: "deletions", value: deleted, repository },
    { measure: "linesChanged", value: added + deleted, repository },
    { measure: "netLines", value: Math.abs(added - deleted), repository },
    ...buildProjectGroundingFacts(repo, profile).quoted.map(
      ({ value, unit }): EvidenceFigure => ({
        measure: "description",
        value,
        repository,
        unit,
      })
    ),
  ];
}

/** Totals across the profile, then the sums over the analysed repositories. */
function profileFigures(
  analysis: ContributionClassification,
  profile: GroundingFacts
): EvidenceFigure[] {
  const scores = analysis.contributionScores;
  const { totalAdditions: added, totalDeletions: deleted } = scores;
  const sum = (key: "prsMerged" | "totalAdditions" | "totalDeletions") =>
    analysis.repositoryAnalyses.reduce((total, r) => total + r[key], 0);
  const figures: [Measure, number][] = [
    ["prs", scores.totalPRsMerged],
    ["additions", added],
    ["deletions", deleted],
    ["linesChanged", added + deleted],
    ["netLines", Math.abs(added - deleted)],
    ["avgPRSize", scores.avgPRSize],
    ["commits", scores.totalCommits],
    ["reviews", scores.totalReviews],
    ["repos", profile.maxRepos],
    ["prs", sum("prsMerged")],
    ["additions", sum("totalAdditions")],
    ["deletions", sum("totalDeletions")],
  ];
  return figures.map(([measure, value]) => ({
    measure,
    value,
    repository: null,
  }));
}

/**
 * The best figures for `values`, one each, out of `candidates`. An exact match
 * beats a rounded one; then the bullet's own repository beats a profile total,
 * which beats another repository; then the closest number wins.
 */
function bestMatch(
  values: number[],
  candidates: EvidenceFigure[][],
  abbreviated: boolean,
  repo: RepositoryAnalysis | null
): EvidenceFigure[] {
  const scope = ({ repository }: EvidenceFigure) =>
    repository === null ? 1 : repository === repo?.nameWithOwner ? 0 : 2;

  return (
    candidates
      .filter((figures) =>
        figures.every(
          (f, i) =>
            // Any count up to the total is true: "3 repositories" of 8.
            f.measure === "repos" || covers(values[i], f.value, abbreviated)
        )
      )
      .map((figures) => ({
        figures,
        rounded: figures.some((f, i) => f.value !== values[i]) ? 1 : 0,
        scope: scope(figures[0]),
        distance: figures.reduce(
          (total, f, i) => total + Math.abs(f.value - values[i]),
          0
        ),
      }))
      .sort(
        (a, b) =>
          a.rounded - b.rounded || a.scope - b.scope || a.distance - b.distance
      )[0]?.figures ?? []
  );
}

function findSources(
  claim: NumberClaim,
  figures: EvidenceFigure[],
  repo: RepositoryAnalysis | null
): EvidenceFigure[] {
  if (claim.isDiff) {
    // Figures are listed per diff, so the nth additions go with the nth
    // deletions: the two halves of "+420/-60" can't come from different repos.
    const deletions = figures.filter((f) => f.measure === "deletions");
    const diffs = figures
      .filter((f) => f.measure === "additions")
      .map((additions, i) => [additions, deletions[i]]);
    return bestMatch(claim.values, diffs, claim.abbreviated, repo);
  }

  const candidates = figures
    .filter(
      (f) =>
        MEASURES[claim.kind].includes(f.measure) &&
        (f.measure !== "description" || f.unit === claim.quoteUnit)
    )
    .map((f) => [f]);
  return claim.values.flatMap((value) =>
    bestMatch([value], candidates, claim.abbreviated, repo)
  );
}

function repoStatus(
  repository: string,
  repo: RepositoryAnalysis | null,
  analysis: ContributionClassification
): BulletEvidence["repoStatus"] {
  if (repo) return "matched";
  const key = repository.trim().toLowerCase();
  if (!key) return "none";
  return analysis.repositoryAnalyses.some((r) => r.name.toLowerCase() === key)
    ? "ambiguous"
    : "unknown";
}

/**
 * Traces a resume bullet back to the GitHub data it was written from, using
 * the same facts the generator checks the bullet against.
 */
export function explainBullet(
  text: string,
  repository: string,
  analysis: ContributionClassification
): BulletEvidence {
  const repos = analysis.repositoryAnalyses;
  const repo = resolveRepo(analysis, repository);
  const profile = buildGroundingFacts(analysis);
  const facts = buildBulletGroundingFacts(text, repo, profile, repos.length);

  // A bullet checked against its own repository is explained by it alone.
  const figures: EvidenceFigure[] =
    repo && facts !== profile
      ? [
          ...repoFigures(repo, profile),
          {
            measure: "repos",
            value: facts.maxRepos,
            repository: repo.nameWithOwner,
          },
        ]
      : [
          ...repos.flatMap((r) => repoFigures(r, profile)),
          ...profileFigures(analysis, profile),
        ];

  return {
    repoStatus: repoStatus(repository, repo, analysis),
    repo,
    numbers: findNumberClaims(text, facts)
      // Spelled-out numbers are found after digits; show them in reading order.
      .sort((a, b) => a.index - b.index)
      .map((claim) => ({
        text: claim.text,
        supported: claim.supported,
        sources: claim.supported ? findSources(claim, figures, repo) : [],
      })),
    highlights: repo?.contributionHighlights ?? [],
  };
}
