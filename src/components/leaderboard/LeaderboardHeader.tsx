import Link from "@/components/Link";
import PageHero from "@/components/nd/PageHero";
import PyramidStage from "@/components/leaderboard/PyramidStage";
import { BoardTrail, type Crumb } from "@/components/leaderboard/BoardNav";

/**
 * The leaderboard page header: breadcrumb trail, open board heading, summary
 * sentence, and the monthly season countdown link.
 */
export default function LeaderboardHeader({
  crumbs,
  title,
  description,
  seasonName,
  daysLeft,
  seasonHref,
}: {
  crumbs: Crumb[];
  title: string;
  description: string;
  seasonName: string;
  daysLeft: number;
  seasonHref: string;
}) {
  return (
    <PageHero title={title} stage={<PyramidStage />}>
      {/* The heading names the open board, so the trail stops at its
          parent: World › India › Gujarat above "Ahmedabad". */}
      <BoardTrail
        crumbs={
          crumbs.length > 1 && crumbs[crumbs.length - 1].label === title
            ? crumbs.slice(0, -1)
            : crumbs
        }
      />
      <Link href={seasonHref} className="nd-btn nd-btn-alt">
        {seasonName} season: {daysLeft} {daysLeft === 1 ? "day" : "days"} left
      </Link>
    </PageHero>
  );
}
