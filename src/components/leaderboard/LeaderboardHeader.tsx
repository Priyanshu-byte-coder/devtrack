import Link from "@/components/Link";
import { BoardTrail, type Crumb } from "@/components/leaderboard/BoardNav";
import css from "./board.module.css";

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
    <header className={css.header}>
      <div>
        {/* The heading names the open board, so the trail stops at its
            parent: World › India › Gujarat above "Ahmedabad". */}
        <BoardTrail
          crumbs={
            crumbs.length > 1 && crumbs[crumbs.length - 1].label === title
              ? crumbs.slice(0, -1)
              : crumbs
          }
        />
        <h1
          className={css.title}
          data-long={title.length > 18 ? "" : undefined}
        >
          {title}
        </h1>
        <p className={css.intro}>{description}</p>
      </div>
      <Link href={seasonHref} className={css.season}>
        <span className={css.small}>Season · {seasonName}</span>
        <b>
          {daysLeft} {daysLeft === 1 ? "day" : "days"} left
        </b>
      </Link>
    </header>
  );
}
