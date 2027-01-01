import type { Metadata } from "next";
import Link from "@/components/Link";
import FitText from "@/components/compare/FitText";
import RematchForm from "@/components/compare/RematchForm";
import TowersStage from "@/components/compare/TowersStage";
import { authOptions } from "@/lib/auth";
import { getServerSession } from "@/lib/server-session";
import { getLeaderboardData } from "@/lib/leaderboard";
import { rankEntriesByScoreV2 } from "@/lib/gamification/ranking";
import { ROUNDS, duelPath } from "@/lib/duel";
import { normalizeGitHubUsername } from "@/lib/validate-github-username";
import { pageOpenGraph } from "@/lib/seo/metadata";
import "@/components/compare/compare.css";

type ComparePageProps = {
  searchParams: Promise<{ vs?: string | string[] }>;
};

/** "Challenge @x" on a profile lands here with ?vs=x. */
async function challenged(searchParams: ComparePageProps["searchParams"]) {
  const { vs } = await searchParams;
  return normalizeGitHubUsername(Array.isArray(vs) ? vs[0] : vs);
}

export async function generateMetadata({
  searchParams,
}: ComparePageProps): Promise<Metadata> {
  const opponent = await challenged(searchParams);
  return {
    title: opponent ? `Challenge @${opponent}` : "Compare GitHub profiles",
    description:
      "Put any two GitHub users head to head: streaks, contributions, commits, pull requests and code reviews, scored round by round. Free, no sign-up.",
    alternates: { canonical: "/compare" },
    openGraph: pageOpenGraph({
      title: "Compare GitHub profiles · DevTrack",
      description:
        "Any two developers, head to head on streaks, contributions, PRs and reviews.",
      url: "/compare",
    }),
  };
}

/** Featured duels from the top of the board: 1 vs 2, 1 vs 3, 2 vs 3. */
async function featuredDuels(): Promise<Array<[string, string]>> {
  try {
    const board = await Promise.race([
      getLeaderboardData(false, { period: "all" }),
      new Promise<null>((r) => setTimeout(() => r(null), 2500)),
    ]);
    if (!board) return [];
    const top = rankEntriesByScoreV2(Object.values(board.leaders).flat())
      .slice(0, 3)
      .map((e) => e.username);
    const pairs: Array<[number, number]> = [
      [0, 1],
      [0, 2],
      [1, 2],
    ];
    return pairs
      .filter(([a, b]) => top[a] && top[b])
      .map(([a, b]) => [top[a], top[b]]);
  } catch {
    return [];
  }
}

export default async function ComparePage({ searchParams }: ComparePageProps) {
  const [opponent, session, duels] = await Promise.all([
    challenged(searchParams),
    getServerSession(authOptions),
    featuredDuels(),
  ]);
  const viewer = session?.githubLogin ?? "";
  const challengesSelf = viewer.toLowerCase() === opponent?.toLowerCase();
  return (
    <>
      <header className="nd-hero cmp-hero">
        <TowersStage />
        <h1>
          {opponent ? (
            <>
              Challenge <FitText>{`@${opponent}`}</FitText>
            </>
          ) : (
            "Compare developers"
          )}
        </h1>
        <RematchForm
          defaultLeft={challengesSelf ? "" : viewer}
          defaultRight={opponent ?? ""}
        />
      </header>

      {duels.length > 0 && (
        <section aria-labelledby="featured-heading" className="nd-section">
          <h2 id="featured-heading" className="nd-h2">
            Featured duels
          </h2>
          <ul className="cmp-cards nd-bleed">
            {duels.map(([a, b]) => (
              <li key={`${a}-${b}`}>
                <Link href={duelPath(a, b)} className="cmp-card">
                  <span data-side="left">
                    <FitText>{`@${a}`}</FitText>
                  </span>{" "}
                  <b>VS</b>{" "}
                  <span data-side="right">
                    <FitText>{`@${b}`}</FitText>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="rules-heading" className="nd-section cmp-rules">
        <div className="space-y-6">
          <h2 id="rules-heading" className="nd-h2">
            How a duel is scored
          </h2>
          <p>
            Each stat is a round. Whoever has more takes it; the developer who
            wins the most rounds wins the duel. Both sides are measured from
            public GitHub data the same way. If a DevTrack member hides a stat
            on their profile, that round is a no contest.
          </p>
        </div>
        <ol>
          {ROUNDS.map((round, i) => (
            <li key={round.key}>
              <b>{i + 1}</b>
              {round.label}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
