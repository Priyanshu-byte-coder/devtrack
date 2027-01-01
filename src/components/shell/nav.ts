import {
  Activity,
  Brain,
  Crown,
  FileText,
  FolderGit2,
  GitPullRequest,
  GraduationCap,
  LayoutDashboard,
  MapPin,
  Settings,
  Sparkles,
  Swords,
  Target,
  Trophy,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  /** Translation key suffix in navigation.items (e.g. 'hq', 'leaderboard'). */
  key?: string;
  icon: LucideIcon;
  /** Other routes that belong to this item (e.g. sub-pages). */
  match?: string[];
  /** A star item, like Year in Code. */
  highlight?: boolean;
};

export type NavSection = {
  label: string;
  /** Translation key suffix in navigation.sections (e.g. 'play', 'stats'). */
  key?: string;
  /** Section colour key, a literal class so Tailwind sees it. */
  accent: string;
  items: NavItem[];
};

/**
 * The dashboard menu, grouped like a game's: the fun, competitive things
 * first, then your stats, your people, the extras and the options.
 */
export const APP_NAV: NavSection[] = [
  {
    label: "Play",
    key: "play",
    accent: "[--nav-c:#ffbe2e]",
    items: [
      { href: "/dashboard", label: "HQ", key: "hq", icon: LayoutDashboard },
      {
        href: "/leaderboard",
        label: "Leaderboard",
        key: "leaderboard",
        icon: Trophy,
      },
      {
        href: "/leaderboard/places",
        label: "Places",
        key: "places",
        icon: MapPin,
      },
      {
        href: "/compare",
        label: "Duel a friend",
        key: "duel",
        icon: Swords,
      },
      { href: "/top", label: "Most followed", key: "topDevs", icon: Crown },
      {
        href: "/wrapped",
        label: "Year in Code",
        key: "yearInCode",
        icon: Sparkles,
        highlight: true,
      },
    ],
  },
  {
    label: "Stats",
    key: "stats",
    accent: "[--nav-c:#22d8ff]",
    items: [
      {
        href: "/dashboard/activity",
        label: "Activity",
        key: "activity",
        icon: Activity,
      },
      {
        href: "/dashboard/pull-requests",
        label: "Pull requests",
        key: "pullRequests",
        icon: GitPullRequest,
      },
      {
        href: "/dashboard/repositories",
        label: "Repositories",
        key: "repositories",
        icon: FolderGit2,
        match: ["/dashboard/repo-health", "/dashboard/repo-comparison"],
      },
      { href: "/dashboard/goals", label: "Goals", key: "goals", icon: Target },
    ],
  },
  {
    label: "Power-ups",
    key: "powerUps",
    accent: "[--nav-c:#d9a6ff]",
    items: [
      {
        href: "/dashboard/career-intelligence",
        label: "AI resume",
        key: "careerIntelligence",
        icon: FileText,
      },
      {
        href: "/dashboard/personality",
        label: "Personality",
        key: "personality",
        icon: Brain,
      },
      {
        href: "/dashboard/project-tutor",
        label: "Project tutor",
        key: "projectTutor",
        icon: GraduationCap,
      },
    ],
  },
  {
    label: "Options",
    key: "options",
    accent: "[--nav-c:var(--nav-plain)]",
    items: [
      {
        href: "/dashboard/settings",
        label: "Settings",
        key: "settings",
        icon: Settings,
      },
    ],
  },
];

function matchesPath(item: NavItem, pathname: string): boolean {
  if (item.href === "/dashboard") return pathname === "/dashboard";
  return [item.href, ...(item.match ?? [])].some(
    (href) => pathname === href || pathname.startsWith(`${href}/`)
  );
}

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (!matchesPath(item, pathname)) return false;
  // An item under another one wins on its own pages: Places, not
  // Leaderboard, on /leaderboard/places.
  return !APP_NAV.some((section) =>
    section.items.some(
      (other) =>
        other !== item &&
        other.href.startsWith(`${item.href}/`) &&
        matchesPath(other, pathname)
    )
  );
}

/** The section of the page you're on: its colour lights up the whole frame. */
export function activeSection(pathname: string): NavSection | undefined {
  return APP_NAV.find((section) =>
    section.items.some((item) => isNavItemActive(item, pathname))
  );
}
