import { Suspense, type CSSProperties } from "react";
import { ArrowRight } from "lucide-react";
import Link from "@/components/Link";
import { BANDS } from "@/components/compare/arena/fighters";
import { TIERS } from "@/lib/gamification/scoring";
import type { LandingBoard, LandingLeader } from "../arcade/types";
import css from "./landing.module.css";

const fmt = new Intl.NumberFormat("en-US");

function FullBoard() {
  return (
    <Link href="/leaderboard" className={css.more}>
      Full leaderboard
      <ArrowRight size={16} aria-hidden="true" />
    </Link>
  );
}

/** Stands in while the board loads, with the same row heights. */
export function HiScoreBoardSkeleton() {
  return (
    <div className={css.board} aria-busy="true">
      <ol className={css.leaders} aria-label="Loading the top five">
        {[1, 2, 3, 4, 5].map((place) => (
          <li key={place}>
            <div className={css.leader}>
              <span className={css.place}>{place}</span>
              <span className={css.ghostFace} />
              <span className={css.ghost} style={{ width: "60%" }} />
              <span className={css.ghost} style={{ width: "3em" }} />
            </div>
          </li>
        ))}
      </ol>
      <div className={css.boardFoot}>
        <span>Loading players…</span>
        <FullBoard />
      </div>
    </div>
  );
}

function Leader({ leader, place }: { leader: LandingLeader; place: number }) {
  const band = BANDS[TIERS.indexOf(leader.tier)];
  return (
    <Link
      href={`/u/${leader.username.toLowerCase()}`}
      className={css.leader}
      style={band ? ({ "--c": band.color } as CSSProperties) : undefined}
    >
      <span className={css.place}>{place}</span>
      <i
        className={css.face}
        style={{
          backgroundImage: `url("https://avatars.githubusercontent.com/${encodeURIComponent(leader.username)}?s=96")`,
        }}
      />
      <span>
        <b>{leader.username}</b>
        {band && <span className={css.tierChip}>{band.name}</span>}
      </span>
      <span className={css.points}>
        <span>{fmt.format(leader.scoreV2)}</span>
        <small>points</small>
      </span>
    </Link>
  );
}

/** The live top five. */
export default function HiScoreBoard({
  leaders,
  playerCount,
  unavailable = false,
}: {
  leaders: LandingLeader[];
  playerCount: number;
  /** The scores couldn't be loaded; don't claim the board is empty. */
  unavailable?: boolean;
}) {
  return (
    <div className={css.board}>
      {unavailable ? (
        // data-github-busy: the page cache keeps a degraded page for two
        // minutes instead of an hour, so a slow leaderboard build right after
        // a deploy doesn't leave "Scores unavailable" on the home page.
        <p data-github-busy="" className={css.boardNote}>
          <b>Scores unavailable.</b>
          <Link href="/leaderboard" className={css.more}>
            See the full board
          </Link>
        </p>
      ) : leaders.length === 0 ? (
        <p className={css.boardNote}>
          <b>No players yet.</b>
          Be player 1.
        </p>
      ) : (
        <ol className={css.leaders}>
          {leaders.map((leader, i) => (
            <li key={leader.username}>
              <Leader leader={leader} place={i + 1} />
            </li>
          ))}
        </ol>
      )}
      <div className={css.boardFoot}>
        <span>
          {unavailable
            ? "Try again soon"
            : `${fmt.format(playerCount)} ${playerCount === 1 ? "player" : "players"} ranked`}
        </span>
        <FullBoard />
      </div>
    </div>
  );
}

async function LiveBoard({ board }: { board: Promise<LandingBoard> }) {
  const { leaders, playerCount, unavailable } = await board;
  return (
    <HiScoreBoard
      leaders={leaders}
      playerCount={playerCount}
      unavailable={unavailable}
    />
  );
}

/** Proof, right under the hero: who is on top right now. */
export function HiScores({ board }: { board: Promise<LandingBoard> }) {
  return (
    <section aria-labelledby="scores-heading" className={css.block}>
      <div className={`${css.wrap} ${css.split}`}>
        <div className={css.intro}>
          <p className={`${css.kicker} ${css.live}`}>Global · live</p>
          <h2 id="scores-heading" className={css.heading}>
            Hi-scores
          </h2>
          <p className={css.lead}>
            The five best on DevTrack right now. Scores come from public GitHub
            activity, and ranks move every day.
          </p>
          <div className={css.introActions}>
            <Link href="/compare" className={css.button}>
              Duel any two developers
            </Link>
          </div>
        </div>
        <Suspense fallback={<HiScoreBoardSkeleton />}>
          <LiveBoard board={board} />
        </Suspense>
      </div>
    </section>
  );
}
