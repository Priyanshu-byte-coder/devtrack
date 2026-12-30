import { ChevronRight } from "lucide-react";
import Link from "@/components/Link";
import css from "@/components/leaderboard/board.module.css";

/**
 * The leaderboard's navigation: the trail back up to World, and the board
 * tabs (World, Country, State, City, College, Top places).
 */

export type Crumb = { label: string; href?: string };

/**
 * Where the open board sits: World › India › Gujarat. A step with a link
 * leads back up; one without is the open page itself (World on the world
 * board). Names wrap rather than truncate.
 */
export function BoardTrail({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className={css.trail}>
      <ol>
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          return (
            <li key={`${index}-${crumb.label}`}>
              {index > 0 && (
                <ChevronRight aria-hidden="true" width={14} height={14} />
              )}
              {crumb.href ? (
                <Link href={crumb.href}>{crumb.label}</Link>
              ) : (
                <span aria-current={last ? "page" : undefined}>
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
 * narrowest, then the Places ranking at the far end. Three to a row on a
 * phone.
 */
export function BoardTabs({ tabs }: { tabs: BoardTab[] }) {
  return (
    <nav aria-label="Board" className={css.tabs}>
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          className="nd-line"
          aria-current={tab.active ? "page" : undefined}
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
    <nav aria-label="Rank places by" className={css.kinds}>
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          scroll={false}
          aria-current={item.active ? "page" : undefined}
          className={`nd-line ${css.chip}`}
        >
          {item.label}
          {item.count !== undefined && <span>{item.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
