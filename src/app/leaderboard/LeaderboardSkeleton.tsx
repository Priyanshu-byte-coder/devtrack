import board from "@/components/leaderboard/board.module.css";
import city from "@/components/city/city.module.css";

/** The top three and the first rows while the board loads. */
export default function LeaderboardSkeleton() {
  return (
    <div role="status" aria-label="Loading the leaderboard" aria-busy="true">
      <div className={`${board.ghost} ${board.ghostStage}`} />
      <div className={`${board.list} ${city.rows}`}>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className={board.row}>
            <span className={board.ghost} />
            <span className={`${board.ghost} ${board.crest}`} />
            <span className={board.ghost} style={{ width: "min(70%, 16em)" }} />
          </div>
        ))}
      </div>
    </div>
  );
}
