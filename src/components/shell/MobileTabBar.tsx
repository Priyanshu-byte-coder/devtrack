"use client";

import Link from "@/components/Link";
import { useTranslations } from "next-intl";
import {
  LayoutDashboard,
  Menu,
  Swords,
  Target,
  Trophy,
  type LucideIcon,
} from "lucide-react";

const TABS: Array<{
  href: string;
  key: "hq" | "board" | "duel" | "goals";
  icon: LucideIcon;
  /** The button's colour when lit, a literal class so Tailwind sees it. */
  tone: string;
  /** Lights up on this page only, not on the ones under it. */
  exact?: boolean;
}> = [
  {
    href: "/dashboard",
    key: "hq",
    icon: LayoutDashboard,
    tone: "[--nav-c:#ffbe2e]",
    exact: true,
  },
  {
    href: "/leaderboard",
    key: "board",
    icon: Trophy,
    tone: "[--nav-c:#22d8ff]",
  },
  { href: "/compare", key: "duel", icon: Swords, tone: "[--nav-c:#ff8495]" },
  {
    href: "/dashboard/goals",
    key: "goals",
    icon: Target,
    tone: "[--nav-c:#2fdc6c]",
  },
];

/**
 * The signed-in app's bottom bar on phones and tablets, built like a control
 * panel: the four places people go most, and Menu for the rest. The page
 * you're on is a lit button.
 */
export default function MobileTabBar({
  pathname,
  onMenu,
  menuOpen,
}: {
  pathname: string;
  onMenu: () => void;
  menuOpen: boolean;
}) {
  const t = useTranslations("navigation");

  return (
    <nav
      aria-label={t("tabs.quickNavAria")}
      className="mobile-tabbar dash-tabs"
    >
      {TABS.map(({ href, key, icon: Icon, tone, exact }) => {
        const active =
          pathname === href || (!exact && pathname.startsWith(`${href}/`));
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={tone}
          >
            <Icon aria-hidden="true" />
            {t(`tabs.${key}`)}
          </Link>
        );
      })}
      <button
        type="button"
        onClick={onMenu}
        aria-expanded={menuOpen}
        aria-label={t("tabs.openMenuAria")}
        className="[--nav-c:#d9a6ff]"
      >
        <Menu aria-hidden="true" />
        {t("tabs.menu")}
      </button>
    </nav>
  );
}
