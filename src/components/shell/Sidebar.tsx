"use client";

import Link from "@/components/Link";
import { Star } from "lucide-react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import Brand from "@/components/shell/Brand";
import DevLookup from "@/components/shell/DevLookup";
import { APP_NAV, isNavItemActive } from "@/components/shell/nav";

/** Your login, linking to your public card (or to going public). */
function PlayerChip({ publicLogin }: { publicLogin: string | null }) {
  const t = useTranslations("navigation");
  const { data: session } = useSession();
  const login = session?.githubLogin;
  if (!login) return null;
  return (
    <Link
      href={
        publicLogin
          ? `/u/${publicLogin.toLowerCase()}`
          : "/dashboard/settings#settings-profile"
      }
      className="dash-player"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
      <img
        src={`https://avatars.githubusercontent.com/${encodeURIComponent(login)}?s=96`}
        alt=""
        width={44}
        height={44}
      />
      <span>
        <b>{login}</b>
        {publicLogin ? t("playerChip.viewCard") : t("playerChip.goPublic")}
      </span>
    </Link>
  );
}

/**
 * The side of the cabinet: a solid blue panel. The page you're on is a lit
 * strip of tape that runs into the panel's coloured edge.
 */
export default function Sidebar({
  pathname,
  publicLogin,
}: {
  pathname: string;
  publicLogin: string | null;
}) {
  const t = useTranslations("navigation");
  return (
    <aside data-tour="nav" className="dash-side">
      <Brand className="dash-brand" />
      <nav aria-label={t("dashboard")}>
        {APP_NAV.map((section) => (
          <ul
            key={section.label}
            aria-label={
              section.key ? t(`sections.${section.key}`) : section.label
            }
            className={section.accent}
          >
            {section.items.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={
                      isNavItemActive(item, pathname) ? "page" : undefined
                    }
                  >
                    <Icon aria-hidden="true" />
                    <span>
                      {item.key ? t(`items.${item.key}`) : item.label}
                    </span>
                    {item.highlight && (
                      <Star
                        role="img"
                        aria-label={t("shell.featuredAria")}
                        className="dash-star"
                      />
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        ))}
      </nav>
      <DevLookup />
      <PlayerChip publicLogin={publicLogin} />
    </aside>
  );
}
