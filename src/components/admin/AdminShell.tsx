"use client";

import {
  ChartNoAxesCombined,
  ClipboardList,
  Clock,
  Flag,
  LayoutDashboard,
  MapPin,
  Undo2,
  Users,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import Link from "@/components/Link";
import ThemeSwitch from "@/components/theme/ThemeSwitch";
import "./admin.css";

const NAV = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/players", label: "Players", icon: Users },
  { href: "/admin/review", label: "Review", icon: Flag },
  { href: "/admin/insights", label: "Insights", icon: ChartNoAxesCombined },
  { href: "/admin/places", label: "Places", icon: MapPin },
  { href: "/admin/jobs", label: "Jobs", icon: Clock },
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
  const nav = useRef<HTMLElement>(null);

  // On a phone the pages don't all fit: bring the open one into view.
  useEffect(() => {
    const link = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (link)
      nav.current!.scrollLeft =
        link.offsetLeft - (nav.current!.clientWidth - link.offsetWidth) / 2;
  }, [pathname]);

  return (
    // Members' data: keep it out of Clarity session replays (ClarityScript).
    <div className="adm" data-clarity-mask="True">
      <aside className="adm-side">
        <Link href="/admin" className="adm-brand nd-title">
          {/* eslint-disable-next-line @next/next/no-img-element -- a 4 KB SVG */}
          <img src="/favicon.svg" alt="" width={28} height={28} />
          DevTrack <span>Admin</span>
        </Link>
        <nav ref={nav} aria-label="Admin">
          <ul>
            {NAV.map(({ href, label, icon: Icon }) => (
              <li key={href}>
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
