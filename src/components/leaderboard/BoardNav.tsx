import { ChevronRight } from "lucide-react";
import Link from "@/components/Link";

/**
 * The leaderboard's navigation: the trail back up to World, and the board
 * tabs (World · Country · State · City · College · Top places).
 */

export type Crumb = { label: string; href: string };

/** The boards above the open one: World › India › Gujarat. */
export function BoardTrail({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="lb-trail">
        {crumbs.map((crumb, index) => (
          <li key={crumb.href}>
            {index > 0 && <ChevronRight aria-hidden="true" size={20} />}
            <Link href={crumb.href} className="nd-line nd-chip">
              {crumb.label}
            </Link>
          </li>
        ))}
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
 * Every board, widest to narrowest, then the Places ranking. Two rows of
 * three on a phone, one row on wider screens. Colours come from `data-board`.
 */
export function BoardTabs({ tabs }: { tabs: BoardTab[] }) {
  return (
    <nav aria-label="Board" className="lb-tabs">
      {tabs.map((tab) => (
        <Link
          key={tab.id}
          href={tab.href}
          aria-current={tab.active ? "page" : undefined}
          data-board={tab.id}
          className="nd-line nd-chip"
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** On Top places: which kind of place is ranked, and how many of each. */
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
    <nav aria-label="Rank places by" className="lb-chips">
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          scroll={false}
          aria-current={item.active ? "page" : undefined}
          data-board={item.key}
          className="nd-line nd-chip"
        >
          {item.label}
          {item.count !== undefined && <span>{item.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
