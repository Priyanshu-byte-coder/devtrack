"use client";

import Link from "@/components/Link";
import {
  ArrowRight,
  BookOpen,
  Gamepad2,
  Github,
  Globe2,
  Menu,
  Sparkles,
  Swords,
  Trophy,
  X,
  type LucideIcon,
} from "lucide-react";
import { useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Mark } from "@/components/shell/site/Brand";
import SiteLookup from "@/components/shell/site/SiteLookup";
import SiteTheme from "@/components/shell/site/SiteTheme";
import s from "@/components/shell/site/site.module.css";

type NavItem = { href: string; label: string };

/** The phone menu's stages: tiles, each with a one-line pitch. */
type Stage = {
  href: string;
  /** Key under navigation.mobileMenu.stages for the label and blurb. */
  id: "leaderboard" | "duel" | "topDevs" | "guides" | "powerUps" | "yearInCode";
  icon: LucideIcon;
  /** The tile's light, one of the night tokens. */
  tone: string;
};

const STAGES: Stage[] = [
  { href: "/leaderboard", id: "leaderboard", icon: Trophy, tone: "--gold" },
  { href: "/compare", id: "duel", icon: Swords, tone: "--p2" },
  { href: "/top", id: "topDevs", icon: Globe2, tone: "--diamond" },
  { href: "/guides", id: "guides", icon: BookOpen, tone: "--platinum" },
  { href: "/#features", id: "powerUps", icon: Gamepad2, tone: "--legend" },
  { href: "/wrapped", id: "yearInCode", icon: Sparkles, tone: "--bronze" },
];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

function isActivePath(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  if (href.includes("#")) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

const SIGN_IN_HREF = "/api/auth/signin/github?callbackUrl=/dashboard";
const REPO_URL = "https://github.com/Priyanshu-byte-coder/devtrack";

/**
 * Header for public pages (landing, legal, docs, public profiles). Signed-in
 * pages use the app shell instead and hide this header. It is night in every
 * theme, like the redesigned pages under it.
 */
export default function AppNavbar() {
  const t = useTranslations("navigation");
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const handleAnchorClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    href: string
  ) => {
    const hashIndex = href.indexOf("#");
    if (hashIndex === -1) return;
    const el = document.getElementById(href.slice(hashIndex + 1));
    if (el) {
      e.preventDefault();
      setMobileOpen(false);
      el.scrollIntoView({ behavior: "smooth" });
    }
  };

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 8);
    fn();
    window.addEventListener("scroll", fn, { passive: true });
    return () => window.removeEventListener("scroll", fn);
  }, [pathname]);

  // While the menu is open: the page behind can't scroll, Escape closes it,
  // Tab stays between the close button and the menu, and focus starts on the
  // first stage and returns to the button after. Widening the window past
  // the phone layout closes it too.
  useEffect(() => {
    if (!mobileOpen) return;
    const toggle = toggleRef.current;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    panelRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const items = [
        toggle,
        ...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE),
      ].filter((el): el is HTMLElement => Boolean(el?.offsetParent));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement as HTMLElement | null;
      if (!at || !items.includes(at)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && at === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const wide = window.matchMedia?.("(min-width: 768px)");
    const onWide = () => wide?.matches && setMobileOpen(false);
    window.addEventListener("keydown", onKey);
    wide?.addEventListener("change", onWide);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
      wide?.removeEventListener("change", onWide);
      toggle?.focus();
    };
  }, [mobileOpen]);

  const isAuthenticated = status === "authenticated" && Boolean(session);
  const isPublicProfileRoute = pathname.startsWith("/u/");

  const navItems = useMemo<NavItem[]>(
    () => [
      { href: "/#features", label: t("features") },
      { href: "/leaderboard", label: t("leaderboard") },
      { href: "/compare", label: t("compare") },
    ],
    [t]
  );

  // The signed-in app shell provides its own navigation.
  if (pathname === "/wrapped" || pathname.startsWith("/dashboard")) return null;

  const primaryAction = isAuthenticated ? (
    <Link href="/dashboard" className={`${s.btn} ${s.primary}`}>
      {t("openDashboard")}
      <ArrowRight className={s.icon} aria-hidden="true" />
    </Link>
  ) : isPublicProfileRoute ? null : (
    <Link
      href={SIGN_IN_HREF}
      prefetch={false}
      className={`${s.btn} ${s.primary}`}
    >
      {t("signInCta")}
    </Link>
  );

  return (
    <>
      <header
        className={`site-navbar ${s.bar}`}
        data-raised={scrolled || mobileOpen ? "" : undefined}
      >
        <div className={s.barInner}>
          <Link href={isAuthenticated ? "/dashboard" : "/"} className={s.brand}>
            <Mark />
            DevTrack
          </Link>

          <nav className={s.nav} aria-label={t("main")}>
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={(e) => handleAnchorClick(e, item.href)}
                aria-current={
                  isActivePath(pathname, item.href) ? "page" : undefined
                }
                className={s.navLink}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className={s.actions}>
            <SiteTheme />
            {primaryAction}
          </div>

          <button
            ref={toggleRef}
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            className={`${s.btn} ${s.menuToggle}`}
            aria-expanded={mobileOpen}
            aria-controls="app-mobile-nav"
            aria-label={mobileOpen ? t("closeMenu") : t("openMenu")}
          >
            {mobileOpen ? (
              <X className={s.icon} aria-hidden="true" />
            ) : (
              <Menu className={s.icon} aria-hidden="true" />
            )}
            <span aria-hidden="true">
              {mobileOpen
                ? t("mobileMenu.closeButton")
                : t("mobileMenu.menuButton")}
            </span>
          </button>
        </div>
      </header>

      {/* Outside the header: its backdrop blur would make it the containing
          block for this fixed overlay and squash it to the header height. */}
      {mobileOpen && (
        <div
          id="app-mobile-nav"
          role="dialog"
          aria-modal="true"
          aria-label={t("main")}
          className={s.overlay}
        >
          {/* Tapping outside the panel closes it. */}
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
            className={s.scrim}
          />
          <div ref={panelRef} className={s.sheet}>
            <p className={s.menuKicker}>{t("mobileMenu.selectStage")}</p>

            <nav aria-label={t("main")}>
              <ul className={s.stages}>
                {STAGES.map(({ href, id, icon: Icon, tone }, i) => (
                  <li key={href}>
                    <Link
                      href={href}
                      onClick={(e) => handleAnchorClick(e, href)}
                      aria-current={
                        isActivePath(pathname, href) ? "page" : undefined
                      }
                      className={s.stage}
                      style={{ "--c": `var(${tone})` } as React.CSSProperties}
                    >
                      <span className={s.stageTop}>
                        <span className={s.stageIcon}>
                          <Icon className={s.icon} aria-hidden="true" />
                        </span>
                        <span aria-hidden="true" className={s.stageNo}>
                          {String(i + 1).padStart(2, "0")}
                        </span>
                      </span>
                      <span>
                        <span className={s.stageLabel}>
                          {t(`mobileMenu.stages.${id}.label`)}
                        </span>
                        <span className={s.stageBlurb}>
                          {t(`mobileMenu.stages.${id}.blurb`)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>

            <SiteLookup />

            {isAuthenticated ? (
              <Link
                href="/dashboard"
                className={`${s.btn} ${s.primary} ${s.signIn}`}
              >
                {t("openDashboard")}
                <ArrowRight className={s.icon} aria-hidden="true" />
              </Link>
            ) : (
              <Link
                href={SIGN_IN_HREF}
                prefetch={false}
                className={`${s.btn} ${s.primary} ${s.signIn}`}
              >
                <Github className={s.icon} aria-hidden="true" />
                {t("mobileMenu.signInWithGitHub")}
              </Link>
            )}

            <div className={s.menuFoot}>
              <span className={s.menuTheme}>
                {t("mobileMenu.theme")} <SiteTheme place="above" />
              </span>
              <a
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={s.star}
              >
                <Github className={s.icon} aria-hidden="true" />
                {t("mobileMenu.starOnGitHub")}
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
