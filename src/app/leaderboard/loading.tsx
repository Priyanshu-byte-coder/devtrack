import LeaderboardHeader from "@/components/leaderboard/LeaderboardHeader";
import LeaderboardSkeleton from "@/app/leaderboard/LeaderboardSkeleton";
import css from "@/components/leaderboard/board.module.css";

export default function Loading() {
  return (
    <div className={`nd ${css.page}`}>
      <LeaderboardHeader
        as="p"
        crumbs={[{ label: "World" }]}
        title="Leaderboard"
        description="Developers who made their profile public, ranked by streak, commits and pull requests."
      >
        <div className={css.waiting} />
      </LeaderboardHeader>
      <div className={css.body}>
        <LeaderboardSkeleton />
      </div>
    </div>
  );
}
