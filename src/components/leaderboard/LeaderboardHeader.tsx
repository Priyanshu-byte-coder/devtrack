import Link from "@/components/Link";
import PageHero from "@/components/nd/PageHero";
import GlobeStage from "@/components/leaderboard/GlobeStage";
import PyramidStage from "@/components/leaderboard/PyramidStage";
import DropIn from "@/components/leaderboard/DropIn";
import { BoardTrail, type Crumb } from "@/components/leaderboard/BoardNav";
import type { GlobeCountry } from "@/components/leaderboard/stage/globe";
import "./leaderboard.css";

/** The open board's name, the way back up, a way onto its pyramid and this month's season. */
export default function LeaderboardHeader({
  crumbs,
  title,
  seasonName,
  daysLeft,
  seasonHref,
  players = false,
  countries,
}: {
  /** The boards above this one. Empty on the world board. */
  crumbs: Crumb[];
  title: string;
  seasonName: string;
  daysLeft: number;
  seasonHref: string;
  /** The page lists players, so the visitor can join them on the pyramid. */
  players?: boolean;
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
      {players && <DropIn />}
      <Link href={seasonHref} className="nd-btn nd-btn-alt lb-season">
        {seasonName} season: {daysLeft} {daysLeft === 1 ? "day" : "days"} left
      </Link>
    </PageHero>
  );
}
