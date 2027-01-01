import "@/components/leaderboard/leaderboard.css";

const ROWS = 8;

/** The board's shapes while it loads: three slabs, then rows. */
export default function LeaderboardSkeleton() {
  return (
    <div role="status" className="lb-skeleton">
      <span className="sr-only">Loading the board</span>
      <h2 aria-hidden="true" className="nd-h2">
        Hall of fame
      </h2>
      <div className="lb-slabs" aria-hidden="true">
        <ol>
          {[1, 2, 3].map((place) => (
            <li key={place} className="lb-slab" data-medal={place}>
              <span className="lb-slab__num">{place}</span>
            </li>
          ))}
        </ol>
      </div>
      <ul className="lb-rows" aria-hidden="true">
        {Array.from({ length: ROWS }, (_, i) => (
          <li key={i} className="lb-row">
            <span className="lb-rank">{i + 4}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
