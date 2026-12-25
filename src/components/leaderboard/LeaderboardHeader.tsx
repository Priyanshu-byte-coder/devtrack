import Link from "@/components/Link";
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
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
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
          className={`mt-2 break-words font-pixel uppercase leading-none text-[var(--foreground)] ${
            // Long college names step down a size so they wrap less.
            title.length > 18
              ? "text-[clamp(1.5rem,3.5vw,2.5rem)]"
              : "text-[clamp(2rem,5vw,3.25rem)]"
          }`}
        >
          {title}
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted-foreground)]">
          {description}
        </p>
      </div>
      <Link
        href={seasonHref}
        className="px-frame flex items-baseline gap-2 bg-[var(--card)] px-3 py-2 transition-colors hover:bg-[var(--control)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:block sm:px-4 sm:py-3 sm:text-right"
      >
        {/* One line on a phone, a stacked box from sm up. */}
        <span className="block font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
          Season · {seasonName}
        </span>
        <span className="block font-pixel text-xs uppercase text-[var(--card-foreground)] sm:mt-1 sm:text-lg">
          {daysLeft} {daysLeft === 1 ? "day" : "days"} left
        </span>
      </Link>
    </header>
  );
}
