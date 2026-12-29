import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "@/components/Link";
import Arena from "@/components/compare/arena/Arena";
import css from "@/components/compare/arena/arena.module.css";
import {
  BANDS,
  face,
  nth,
  toRow,
  type Fighter,
} from "@/components/compare/arena/fighters";
import type { CSSProperties } from "react";
import { readNames } from "@/components/compare/arena/names";
import { authOptions } from "@/lib/auth";
import { ROUNDS, duelPath } from "@/lib/duel";
import { rankEntriesByScoreV2 } from "@/lib/gamification/ranking";
import {
  TIERS,
  levelFromXp,
  tierForScore,
  xpFromTotals,
} from "@/lib/gamification/scoring";
import { getLeaderboardData } from "@/lib/leaderboard";
import { pageOpenGraph } from "@/lib/seo/metadata";
import { getServerSession } from "@/lib/server-session";
import { normalizeGitHubUsername } from "@/lib/validate-github-username";

export const metadata: Metadata = {
  title: "Compare GitHub profiles",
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

/** Everyone on the board, best first. Nobody if it takes too long: any two
    names can still be typed in. */
async function loadFighters(): Promise<Fighter[]> {
  try {
    const board = await Promise.race([
      getLeaderboardData(false, { period: "all" }),
      new Promise<null>((r) => setTimeout(() => r(null), 2500)),
    ]);
    if (!board) return [];
    return rankEntriesByScoreV2(Object.values(board.leaders).flat()).map(
      ({ username, avatarUrl, streak, commits, prs, ...entry }) => {
        const { reviews = 0, scoreV2: score = 0 } = entry;
        const xp = xpFromTotals({ commits, prs, reviews });
        return {
          name: username,
          avatar: avatarUrl,
          score,
          tier: TIERS.indexOf(entry.tier ?? tierForScore(score)),
          commits,
          prs,
          reviews,
          streak,
          level: entry.level ?? levelFromXp(xp).level,
          xp,
        };
      }
    );
  } catch {
    return [];
  }
}

/** Featured duels from the top of the board: 1 vs 2, 1 vs 3, 2 vs 3. */
const PAIRS = [
  [0, 1],
  [0, 2],
  [1, 2],
];

type Query = Record<"me" | "vs", string | string[] | undefined>;

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  const query = await searchParams;
  const one = (key: keyof Query) =>
    Array.isArray(query[key]) ? query[key][0] : query[key];
  // "Duel @x" on a profile lands here with Player 2 filled in.
  const opponent = normalizeGitHubUsername(one("vs"));
  // Both names: the form was sent before its script was there.
  const [left, right] = [one("me"), one("vs") ?? ""];
  const duel = left === undefined ? null : readNames(left, right);
  if (duel?.path) redirect(duel.path);
  const [fighters, session] = await Promise.all([
    loadFighters(),
    getServerSession(authOptions),
  ]);
  const duels = PAIRS.filter(([, b]) => fighters[b]).map(
    ([a, b]) => [a, b] as const
  );

  return (
    // Without the board the page still works, but isn't worth caching for long
    // (see lib/public-page-cache.ts).
    <div
      className={css.arena}
      {...(fighters.length ? {} : { "data-github-busy": "" })}
    >
      <Arena
        rows={fighters.map(toRow)}
        viewer={session?.githubLogin ?? null}
        opponent={opponent ?? ""}
        typed={
          left !== undefined && duel?.error
            ? { left, right, error: duel.error }
            : undefined
        }
        title="Duel a friend"
      >
        Every pillar is a real developer, as tall as their DevTrack score. Click
        one to call them out, or type any two GitHub names. Neither needs an
        account.
      </Arena>

      <div className={css.more}>
        {duels.length > 0 && (
          <section aria-labelledby="featured-heading">
            <h2 id="featured-heading">Featured duels</h2>
            <p>The three best on the board, against each other.</p>
            <ul className={css.pairs}>
              {duels.map(([a, b]) => (
                <li key={`${a}-${b}`}>
                  <Link href={duelPath(fighters[a].name, fighters[b].name)}>
                    <Side fighter={fighters[a]} rank={a} />
                    <b>vs</b>
                    <Side fighter={fighters[b]} rank={b} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="rules-heading">
          <h2 id="rules-heading">How a duel is scored</h2>
          <p>
            Each stat is a round. Whoever has more takes it; the developer who
            wins the most rounds wins the duel. Both sides are measured from
            public GitHub data the same way, so it&apos;s a fair fight. If a
            DevTrack member hides a stat on their profile, that round is a no
            contest. The quick duel on a player&apos;s card plays the five
            rounds the leaderboard knows; the full duel plays all eight.
          </p>
          <ol className={css.rules}>
            {ROUNDS.map((round, i) => (
              <li key={round.key}>
                <b>{i + 1}</b>
                {round.label}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

function Side({ fighter, rank }: { fighter: Fighter; rank: number }) {
  return (
    <span>
      <i
        className={css.face}
        style={
          {
            backgroundImage: `url("${face(fighter.avatar, 96)}")`,
            "--c": BANDS[fighter.tier]?.color,
          } as CSSProperties
        }
      />
      <span>
        <b>{fighter.name}</b>
        <small>
          {nth(rank + 1)}, {fighter.score} points
        </small>
      </span>
    </span>
  );
}
