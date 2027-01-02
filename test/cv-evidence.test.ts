import { describe, expect, it } from "vitest";
import { explainBullet } from "@/lib/cv/cv-evidence";
import type {
  ContributionClassification,
  RepositoryAnalysis,
} from "@/types/cv-types";

function repo(
  nameWithOwner: string,
  overrides: Partial<RepositoryAnalysis> = {}
): RepositoryAnalysis {
  return {
    name: nameWithOwner.split("/")[1],
    nameWithOwner,
    url: `https://github.com/${nameWithOwner}`,
    description: null,
    detectedDomains: [],
    languages: ["TypeScript"],
    topics: [],
    complexity: "medium",
    prsMerged: 0,
    totalAdditions: 0,
    totalDeletions: 0,
    relevanceByRole: {},
    ...overrides,
  };
}

const dashboard = repo("acme/dashboard", {
  description: "Stats dashboard used by 300 developers, 20% faster",
  prsMerged: 12,
  totalAdditions: 1900,
  totalDeletions: 1234,
  contributionHighlights: ["Add loading states", "Fix chart legend"],
});
const cli = repo("acme/cli", {
  prsMerged: 10,
  totalAdditions: 450,
  totalDeletions: 40,
});

const analysis: ContributionClassification = {
  techStack: { languages: [], frameworks: [], tools: [] },
  domains: [],
  primaryDomain: "Frontend",
  repositoryAnalyses: [cli, dashboard, repo("acme/site"), repo("beta/site")],
  contributionScores: {
    totalPRsMerged: 25,
    totalCommits: 400,
    totalAdditions: 2600,
    totalDeletions: 1300,
    totalReposContributed: 8,
    totalIssues: 0,
    totalReviews: 6,
    avgPRSize: 156,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-12-25T00:00:00.000Z",
};

/** Each number in the bullet with the figures behind it. */
function sourcesOf(text: string, repository = "", data = analysis) {
  return explainBullet(text, repository, data).numbers.map((n) => [
    n.text,
    ...n.sources.map(
      (s) => `${s.repository ?? "profile"} ${s.measure} ${s.value}`
    ),
  ]);
}

describe("explainBullet numbers", () => {
  it.each([
    ["Merged 12 pull requests.", "12", "prs 12"],
    ["Merged twelve pull requests.", "twelve", "prs 12"],
    ["Merged 10+ pull requests.", "10+", "prs 12"],
    ["Added 1,900 lines.", "1,900", "additions 1900"],
    ["Removed 1,000+ lines.", "1,000+", "deletions 1234"],
    ["Changed 3,134 lines.", "3,134", "linesChanged 3134"],
    ["Made a net increase of 666 lines.", "666", "netLines 666"],
    ["Built for 300 developers.", "300", "description 300"],
    ["Made it twenty percent faster.", "twenty", "description 20"],
    ["Maintained one repository.", "one", "repos 1"],
  ])("traces %s to the bullet's repository", (text, number, source) => {
    expect(sourcesOf(text, "acme/dashboard")).toEqual([
      [number, `acme/dashboard ${source}`],
    ]);
  });

  it.each([
    ["Merged 25 pull requests.", "25", "prs 25"],
    ["Merged 22 pull requests.", "22", "prs 22"],
    ["Averaged 156 lines per PR.", "156", "avgPRSize 156"],
    ["Authored 400 commits.", "400", "commits 400"],
    ["Reviewed 6 pull requests.", "6", "reviews 6"],
    ["Contributed to 3 repositories.", "3", "repos 8"],
    ["Added 2.7K lines.", "2.7K", "additions 2600"],
  ])("traces %s to the whole profile", (text, number, source) => {
    expect(sourcesOf(text)).toEqual([[number, `profile ${source}`]]);
  });

  it("names the repository a general bullet's number belongs to", () => {
    expect(sourcesOf("Merged 10 pull requests.")).toEqual([
      ["10", "acme/cli prs 10"],
    ]);
  });

  it("prefers an exact number to a rounded total", () => {
    // The profile's 1,300 deletions would round down to cover 1,234 as well.
    expect(sourcesOf("Changed 1,234 lines.")).toEqual([
      ["1,234", "acme/dashboard deletions 1234"],
    ]);
  });

  it("picks the closest figure when several round to the number", () => {
    expect(sourcesOf("Changed 1,000+ lines.", "acme/dashboard")).toEqual([
      ["1,000+", "acme/dashboard deletions 1234"],
    ]);
  });

  it("prefers the bullet's repository to an equal number elsewhere", () => {
    const tied = {
      ...analysis,
      repositoryAnalyses: [repo("acme/fork", { prsMerged: 12 }), dashboard],
    };
    expect(
      sourcesOf("Merged 12 PRs across 2 repositories.", "dashboard", tied)[0]
    ).toEqual(["12", "acme/dashboard prs 12"]);
  });

  it("prefers a profile total to an equal number in another repository", () => {
    const tied = {
      ...analysis,
      repositoryAnalyses: [repo("acme/fork", { prsMerged: 25 }), dashboard],
    };
    expect(sourcesOf("Merged 25 pull requests.", "", tied)).toEqual([
      ["25", "profile prs 25"],
    ]);
  });

  it("takes both sides of a diff from the same place", () => {
    expect(sourcesOf("Shipped +1900/-1234 lines.")).toEqual([
      [
        "1900/-1234",
        "acme/dashboard additions 1900",
        "acme/dashboard deletions 1234",
      ],
    ]);
    // acme/cli's additions with acme/dashboard's deletions.
    expect(sourcesOf("Shipped +450/-1234 lines.")).toEqual([["450/-1234"]]);
  });

  it("keeps a diff together when half of it also matches a total", () => {
    const tied = {
      ...analysis,
      repositoryAnalyses: [
        repo("acme/core", { totalAdditions: 2600, totalDeletions: 7 }),
        dashboard,
      ],
    };
    expect(sourcesOf("Shipped +2600/-7 lines.", "", tied)).toEqual([
      ["2600/-7", "acme/core additions 2600", "acme/core deletions 7"],
    ]);
  });

  it("doesn't let a bullet borrow another repository's numbers", () => {
    expect(sourcesOf("Merged 10 pull requests.", "acme/cli")).toEqual([
      ["10", "acme/cli prs 10"],
    ]);
    expect(sourcesOf("Merged 25 pull requests.", "acme/cli")).toEqual([["25"]]);
  });

  it("uses the whole profile when the bullet spans repositories", () => {
    expect(
      sourcesOf("Merged 25 PRs across 2 repositories.", "acme/cli")
    ).toEqual([
      ["25", "profile prs 25"],
      ["2", "profile repos 8"],
    ]);
  });

  it("lists numbers in reading order, spelled out or not", () => {
    expect(
      sourcesOf("Merged twelve PRs across 2 repositories.").map(([n]) => n)
    ).toEqual(["twelve", "2"]);
  });

  it("flags numbers the data doesn't support and gives them no source", () => {
    const { numbers } = explainBullet(
      "Merged 99 pull requests across 9 projects, cutting load time by 40%.",
      "acme/dashboard",
      analysis
    );
    expect(numbers).toEqual([
      { text: "99", supported: false, sources: [] },
      { text: "9", supported: false, sources: [] },
      { text: "40%", supported: false, sources: [] },
    ]);
  });

  it("only quotes a description number with its own unit", () => {
    expect(sourcesOf("Built for 300 users.", "acme/dashboard")).toEqual([
      ["300"],
    ]);
    expect(sourcesOf("Cut load time by 20%.", "acme/dashboard")).toEqual([
      ["20%", "acme/dashboard description 20"],
    ]);
  });

  it("tells apart description numbers that differ only in unit", () => {
    const tool = repo("acme/tool", { description: "20 users, 20% faster" });
    const data = { ...analysis, repositoryAnalyses: [tool] };
    const { numbers } = explainBullet("Made it 20% faster.", "tool", data);
    expect(numbers[0].sources).toEqual([
      {
        measure: "description",
        value: 20,
        repository: "acme/tool",
        unit: "percent",
      },
    ]);
  });

  it("leaves out versions and years", () => {
    expect(sourcesOf("Moved to React 18 during GSSoC 2024.")).toEqual([]);
  });
});

describe("explainBullet repository", () => {
  it.each([
    ["acme/dashboard", "matched", "acme/dashboard"],
    ["Dashboard", "matched", "acme/dashboard"],
    ["", "none", undefined],
    ["  ", "none", undefined],
    ["site", "ambiguous", undefined],
    ["beta/site", "matched", "beta/site"],
    ["other/dashboard", "unknown", undefined],
    ["nope", "unknown", undefined],
  ])("resolves %j as %s", (name, status, expected) => {
    const evidence = explainBullet("Improved docs.", name, analysis);
    expect(evidence.repoStatus).toBe(status);
    expect(evidence.repo?.nameWithOwner).toBe(expected);
  });

  it("returns the merged work behind the repository", () => {
    expect(
      explainBullet("Improved docs.", "acme/dashboard", analysis).highlights
    ).toEqual(["Add loading states", "Fix chart legend"]);
  });

  it("has no highlights for a general bullet or an older analysis", () => {
    for (const name of ["", "acme/cli"]) {
      expect(
        explainBullet("Improved docs.", name, analysis).highlights
      ).toEqual([]);
    }
  });
});
