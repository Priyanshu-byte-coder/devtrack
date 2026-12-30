import Link from "@/components/Link";
import PageHero from "@/components/nd/PageHero";
import GlobeStage from "@/components/leaderboard/GlobeStage";
import PyramidStage from "@/components/leaderboard/PyramidStage";
import TierSteps from "@/components/leaderboard/TierSteps";
import { BoardTrail, type Crumb } from "@/components/leaderboard/BoardNav";
import type { GlobeCountry } from "@/components/leaderboard/stage/globe";
import "./leaderboard.css";

/** The open board's name, the way back up, its tiers and this month's season. */
export default function LeaderboardHeader({
  crumbs,
  title,
  seasonName,
  daysLeft,
  seasonHref,
  tiers = false,
  countries,
}: {
  /** The boards above this one. Empty on the world board. */
  crumbs: Crumb[];
  title: string;
  seasonName: string;
  daysLeft: number;
  seasonHref: string;
  /** The page lists players, so their tiers can be picked. */
  tiers?: boolean;
  /** On Top places: where the players are, for the globe. */
  countries?: GlobeCountry[];
}) {
  return (
    <PageHero
      title={title}
      stage={
        countries ? <GlobeStage countries={countries} /> : <PyramidStage />
      }
      className="lb-hero"
    >
      {crumbs.length > 0 && <BoardTrail crumbs={crumbs} />}
      {tiers && <TierSteps />}
      <Link href={seasonHref} className="nd-btn nd-btn-alt lb-season">
        {seasonName} season: {daysLeft} {daysLeft === 1 ? "day" : "days"} left
      </Link>
    </PageHero>
  );
}
