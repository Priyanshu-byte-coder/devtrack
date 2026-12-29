import LeaderboardSkeleton from "@/app/leaderboard/LeaderboardSkeleton";
import css from "@/components/leaderboard/board.module.css";

export default function Loading() {
  return (
    <>
      <p className={css.title}>Leaderboard</p>
      <p className={css.intro}>
        Developers who made their profile public, ranked by streak, commits and
        pull requests.
      </p>
      <div className={css.controls}>
        <div className={css.filters} data-open="" style={{ height: 118 }} />
      </div>
      <LeaderboardSkeleton />
    </>
  );
}
