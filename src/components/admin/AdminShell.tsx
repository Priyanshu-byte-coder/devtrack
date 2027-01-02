"use client";

import {
  ChartNoAxesCombined,
  ClipboardList,
  Clock,
  Flag,
  LayoutDashboard,
  Link2,
  MapPin,
  Scale,
  TrendingUp,
  Undo2,
  Users,
} from "lucide-react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import Link from "@/components/Link";
import ThemeSwitch from "@/components/theme/ThemeSwitch";
import "./admin.css";
import "./growth.css";

/** Players first, then the numbers, then the panel's own upkeep. */
const NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/players", label: "Players", icon: Users, group: true },
  { href: "/admin/review", label: "Review", icon: Flag },
  { href: "/admin/compare", label: "Compare", icon: Scale },
  {
    href: "/admin/insights",
    label: "Insights",
    icon: ChartNoAxesCombined,
    group: true,
  },
  { href: "/admin/growth", label: "Growth", icon: TrendingUp },
  { href: "/admin/places", label: "Places", icon: MapPin },
  { href: "/admin/links", label: "Links", icon: Link2 },
  { href: "/admin/jobs", label: "Jobs", icon: Clock, group: true },
  { href: "/admin/log", label: "Log", icon: ClipboardList },
];

const isActive = (href: string, pathname: string) =>
  pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`));

/**
 * The frame of every /admin page. Apart from AppShell, which brings the
 * player's own sync, notifications and onboarding.
 */
export default function AdminShell({
  login,
  children,
}: {
  login: string;
  children: ReactNode;
}) {
  const pathname = usePathname();

  return (
    // Members' data: keep it out of Clarity session replays (ClarityScript).
    <div className="adm" data-clarity-mask="True">
      <aside className="adm-side">
        <Link href="/admin" className="adm-brand nd-title">
          {/* eslint-disable-next-line @next/next/no-img-element -- a 4 KB SVG */}
          <img src="/favicon.svg" alt="" width={28} height={28} />
          DevTrack <span>Admin</span>
        </Link>
        <nav aria-label="Admin">
          <ul>
            {NAV.map(({ href, label, icon: Icon, group }) => (
              <li key={href} data-group={group}>
                <Link
                  href={href}
                  aria-current={isActive(href, pathname) ? "page" : undefined}
                >
                  <Icon aria-hidden="true" />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="adm-side__end">
          <ThemeSwitch />
          <Link href="/dashboard" className="adm-back">
            <Undo2 aria-hidden="true" />
            <span>
              Leave admin
              <small>{login}</small>
            </span>
          </Link>
        </div>
      </aside>
      <main className="adm-main">{children}</main>
    </div>
  );
}
