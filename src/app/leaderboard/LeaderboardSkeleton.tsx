import css from "@/components/leaderboard/board.module.css";

const ROWS = 8;

/** The shape of the rows in `LeaderboardRows.tsx`, while they load. */
export default function LeaderboardSkeleton() {
  return (
    <div className={css.wait} role="status">
      <span className="sr-only">Loading the board</span>
      {Array.from({ length: ROWS }, (_, i) => (
        <div key={i} aria-hidden="true">
          <span />
          <span />
          <span style={{ width: `${46 - ((i * 7) % 20)}%` }} />
          <span />
        </div>
      ))}
    </div>
  );
}
