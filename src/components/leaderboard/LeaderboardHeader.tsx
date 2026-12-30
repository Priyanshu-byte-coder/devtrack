import type { CSSProperties, ReactNode } from "react";
import Link from "@/components/Link";
import { BoardTrail, type Crumb } from "@/components/leaderboard/BoardNav";
import css from "@/components/leaderboard/board.module.css";

/**
 * The first screen: the open board's name and what it ranks, the season, and
 * the top three on the podium. Boards without a top three (Following, picking a
 * place) leave it out and get a plain heading.
 */
export default function LeaderboardHeader({
  crumbs,
  title,
  description,
  season,
  as: Title = "h1",
  children,
}: {
  crumbs: Crumb[];
  title: string;
  description: string;
  /** The month being played, and how long is left of it. */
  season?: { name: string; daysLeft: number; href: string };
  /** "p" on the loading screen, which the real heading replaces. */
  as?: "h1" | "p";
  /** The podium. */
  children?: ReactNode;
}) {
  return (
    <div className={css.hero} data-plain={children ? undefined : ""}>
      <header className={css.copy}>
        {/* The heading names the open board, so the trail stops at its
            parent: World › India › Gujarat with "Ahmedabad". */}
        <BoardTrail
          crumbs={
            crumbs.length > 1 && crumbs[crumbs.length - 1].label === title
              ? crumbs.slice(0, -1)
              : crumbs
          }
        />
        <Title
          className={css.title}
          data-short={title.length <= 11 ? "" : undefined}
          style={
            {
              // One long word has to fit the line too.
              "--longest": Math.max(
                ...title.split(/\s+/).map((word) => word.length)
              ),
            } as CSSProperties
          }
        >
          {title}
        </Title>
        <p className={css.lead}>{description}</p>
        {season && (
          <Link href={season.href} className={`nd-line ${css.season}`}>
            <span>{season.name} season</span>
            <b>
              {season.daysLeft} {season.daysLeft === 1 ? "day" : "days"} left
            </b>
          </Link>
        )}
      </header>
      {children}
    </div>
  );
}
