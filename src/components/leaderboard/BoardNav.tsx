import { ChevronRight } from "lucide-react";
import Link from "@/components/Link";

/**
 * The leaderboard's navigation: the trail back up to World, and the board
 * tabs (World · Country · State · City · College · Top places).
 */

export type Crumb = { label: string; href?: string };

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

/**
 * Where the open board sits: World › India › Gujarat. A step with a link
 * leads back up; one without is the open page itself (World on the world
 * board). Names wrap rather than truncate.
 */
export function BoardTrail({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1 font-pixel text-xs uppercase tracking-[0.14em]">
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <li
              key={`${index}-${crumb.label}`}
              className="flex min-w-0 items-center gap-x-1"
            >
              {index > 0 && (
                <ChevronRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)]"
                />
              )}
              {crumb.href ? (
                <Link
                  href={crumb.href}
                  className={`break-words text-[var(--accent)] underline-offset-4 hover:underline ${focusRing}`}
                >
                  {crumb.label}
                </Link>
              ) : (
                <span
                  aria-current={last ? "page" : undefined}
                  className="break-words text-[var(--muted-foreground)]"
                >
                  {crumb.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export type BoardTab = {
  id: string;
  label: string;
  href: string;
  active: boolean;
};

/**
 * One row of tabs for every board: the player boards from widest to
 * narrowest, then the Places ranking, set apart by a solid divider. Three
 * to a row on a phone, all six in one row from `sm` up.
 */
export function BoardTabs({ tabs }: { tabs: BoardTab[] }) {
  const last = tabs.length - 1;
  return (
    <nav aria-label="Board" className="grid grid-cols-3 sm:grid-cols-6">
      {tabs.map((tab, index) => (
        <Link
          key={tab.id}
          href={tab.href}
          aria-current={tab.active ? "page" : undefined}
          className={`flex items-center justify-center px-2 py-3 text-center font-pixel text-xs uppercase tracking-[0.1em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)] ${
            tab.active
              ? "bg-[var(--control)] text-[var(--accent)] shadow-[inset_0_-4px_0_0_var(--accent)]"
              : "text-[var(--muted-foreground)] hover:bg-[var(--control)] hover:text-[var(--foreground)]"
          } ${
            // Dashed dividers between tabs: on a phone the six sit in two
            // rows of three, so the fourth starts a row.
            index === 0
              ? ""
              : index === last
                ? "border-l-4 border-solid border-[var(--border)]"
                : "border-l-2 border-dashed border-[var(--border)]"
          } ${index === 3 ? "max-sm:border-l-0" : ""} ${
            index >= 3 ? "max-sm:border-t-2 max-sm:border-dashed" : ""
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * On the Places ranking: which kind of place is ranked, every kind in view
 * with how many are ranked.
 */
export function KindTabs({
  items,
}: {
  items: Array<{
    key: string;
    label: string;
    count?: number;
    href: string;
    active: boolean;
  }>;
}) {
  return (
    <nav
      aria-label="Rank places by"
      className="grid grid-cols-4 gap-1.5 border-t-4 border-dotted border-[var(--border)] px-3 py-3 sm:flex sm:flex-wrap sm:items-center"
    >
      {/* On a phone the heading ("Top cities") says it, and the four
          kinds share one row. */}
      <span className="font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)] max-sm:sr-only">
        Rank
      </span>
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          scroll={false}
          aria-current={item.active ? "page" : undefined}
          className={`px-frame flex flex-wrap items-baseline justify-center gap-x-1 px-1 py-1 text-center text-xs transition-colors sm:inline-flex sm:gap-x-1.5 sm:px-2.5 sm:text-sm ${focusRing} ${
            item.active
              ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
              : "bg-[var(--control)] text-[var(--card-foreground)] hover:bg-[var(--control-hover)]"
          }`}
        >
          {item.label}
          {item.count !== undefined && (
            <span className="font-pixel text-[10px] opacity-70">
              {item.count}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
