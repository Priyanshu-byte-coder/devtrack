import { Suspense, type CSSProperties } from "react";
import Link from "@/components/Link";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import type { LandingBoard } from "./types";

const TOP = 5;

/** Other ways to win, each its own board. */
const BOARDS = [
  { label: "This month", href: "/leaderboard?period=month" },
  { label: "This week", href: "/leaderboard?period=week" },
  { label: "Country", href: "/leaderboard?scope=country" },
  { label: "City", href: "/leaderboard?scope=city" },
  { label: "College", href: "/leaderboard?scope=college" },
  { label: "Top places", href: "/leaderboard/places" },
];

/** The section around the live top five. */
export function Leaders({ board }: { board: Promise<LandingBoard> }) {
  return (
    <section
      id="board"
      aria-labelledby="board-heading"
      className="lp-board"
      data-scene="trophy"
      data-line="Someone in your city is one PR ahead of you."
    >
      <div className="lp-pin">
        <div className="lp-copy" data-copy>
          <h2 id="board-heading">Own the board</h2>
          <Suspense fallback={<HiScoreBoardSkeleton />}>
            <LiveHiScoreBoard board={board} />
          </Suspense>
          <nav aria-label="More leaderboards" className="lp-chips">
            {BOARDS.map((item) => (
              <Link key={item.label} href={item.href} className="nd-line">
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </section>
  );
}

async function LiveHiScoreBoard({ board }: { board: Promise<LandingBoard> }) {
  return <HiScoreBoard {...await board} />;
}

/** Same rows and heights as the real thing, so nothing moves when it loads. */
export function HiScoreBoardSkeleton() {
  return (
    <div aria-busy="true">
      <ol className="lp-scores" aria-label="Loading the top five">
        {Array.from({ length: TOP }, (_, i) => (
          <li key={i} className="lp-scores__row">
            <span>{i + 1}</span>
            <span>---</span>
            <span />
            <span>----</span>
          </li>
        ))}
      </ol>
      <BoardFooter>Loading players…</BoardFooter>
    </div>
  );
}

function BoardFooter({ children }: { children: string }) {
  return (
    <p className="lp-scores__foot">
      {children}
      <Link href="/leaderboard" className="lp-plain">
        Full board
      </Link>
    </p>
  );
}

/** The live top five, set like an arcade high-score table. */
export default function HiScoreBoard({
  leaders,
  playerCount,
  unavailable = false,
}: LandingBoard) {
  if (unavailable) {
    return (
      // data-github-busy: the page cache keeps a degraded page for two
      // minutes instead of an hour, so a slow leaderboard build right after
      // a deploy doesn't leave "Scores unavailable" on the home page.
      <p data-github-busy="" className="lp-scores__empty">
        Scores unavailable.{" "}
        <Link href="/leaderboard" className="lp-plain">
          See the full board
        </Link>
      </p>
    );
  }

  return (
    <div>
      {leaders.length === 0 ? (
        <p className="lp-scores__empty">No players yet. Be player 1.</p>
      ) : (
        <ol className="lp-scores">
          {leaders.map((leader, i) => {
            const tier = TIER_STYLE[leader.tier];
            return (
              <li key={leader.username}>
                <Link
                  href={`/u/${leader.username.toLowerCase()}`}
                  className="lp-scores__row"
                >
                  <span>{i + 1}</span>
                  <span
                    style={{ "--len": leader.username.length } as CSSProperties}
                  >
                    {leader.username}
                  </span>
                  <span
                    style={{
                      color: `oklch(from ${tier.accent} min(l, var(--text-l)) c h)`,
                    }}
                  >
                    {tier.label}
                  </span>
                  <span>{leader.scoreV2}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
      <BoardFooter>
        {`${playerCount.toLocaleString("en-US")} ${playerCount === 1 ? "player" : "players"} ranked`}
      </BoardFooter>
    </div>
  );
}
