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
import StripMenu from "@/components/StripMenu";
import { useTranslations } from "next-intl";
import { safeCallbackPath } from "@/lib/safe-callback-url";
import { signInHref, signInReturnPath } from "@/lib/sign-in-href";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string };

/** The phone menu's stages: big tiles, each with a one-line pitch. */
type Stage = {
  href: string;
  /** Key under navigation.mobileMenu.stages for the label and blurb. */
  id: "leaderboard" | "duel" | "topDevs" | "guides" | "powerUps" | "yearInCode";
  icon: LucideIcon;
  /** Tile accent, as literal Tailwind classes so they survive purging. */
  tone: string;
};

const STAGES: Stage[] = [
  {
    href: "/leaderboard",
    id: "leaderboard",
    icon: Trophy,
    tone: "[--stage-c:#facc15]",
  },
  {
    href: "/compare",
    id: "duel",
    icon: Swords,
    tone: "[--stage-c:#f87171]",
  },
  {
    href: "/top",
    id: "topDevs",
    icon: Globe2,
    tone: "[--stage-c:#38bdf8]",
  },
  {
    href: "/guides",
    id: "guides",
    icon: BookOpen,
    tone: "[--stage-c:#4ade80]",
  },
  {
    href: "/#features",
    id: "powerUps",
    icon: Gamepad2,
    tone: "[--stage-c:#c084fc]",
  },
  {
    href: "/wrapped",
    id: "yearInCode",
    icon: Sparkles,
    tone: "[--stage-c:#fb923c]",
  },
];

function isActivePath(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  if (href.includes("#")) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

const REPO_URL = "https://github.com/Priyanshu-byte-coder/devtrack";

/**
 * Header for public pages (landing, legal, docs, public profiles). Signed-in
 * pages use the app shell instead and hide this header.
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
  // and focus starts on the first stage and returns to the button after.
  useEffect(() => {
    if (!mobileOpen) return;
    const toggle = toggleRef.current;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    panelRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
      toggle?.focus();
    };
  }, [mobileOpen]);

  const isAuthenticated = status === "authenticated" && Boolean(session);
  const isLanding = pathname === "/";

  // The sign-in page already knows where to go next; its header link keeps
  // that. Read after mounting: useSearchParams would need a Suspense boundary
  // on every public page. After a failed sign-in NextAuth puts a full URL
  // here, so it is checked against the site's real address.
  const [keptReturn, setKeptReturn] = useState<string | null>(null);
  useEffect(() => {
    setKeptReturn(
      pathname.startsWith("/auth/")
        ? safeCallbackPath(
            new URLSearchParams(window.location.search).get("callbackUrl"),
            window.location.origin
          )
        : null
    );
  }, [pathname]);
  const signIn = signInHref(keptReturn ?? signInReturnPath(pathname));

  const navItems = useMemo<NavItem[]>(
    () => [
      { href: "/#features", label: t("features") },
      { href: "/leaderboard", label: t("leaderboard") },
      { href: "/compare", label: t("compare") },
    ],
    [t]
  );

  // The signed-in app shell provides its own navigation. On pages that are
  // public too (leaderboard, compare, /wrapped), CSS hides this header under it.
  if (pathname.startsWith("/dashboard")) return null;

  const primaryAction = isAuthenticated ? (
    <Link href="/dashboard" className="px-btn px-btn-sm">
      {t("openDashboard")}
      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
    </Link>
  ) : (
    <Link href={signIn} className="px-btn px-btn-sm">
      {t("signInCta")}
    </Link>
  );

  return (
    <>
      <header
        data-over={isLanding || undefined}
        data-scrolled={scrolled || mobileOpen || undefined}
        className={cn(
          "site-navbar sticky top-0 z-50 border-b transition-colors duration-200",
          scrolled || mobileOpen
            ? "border-[var(--border)] bg-[color-mix(in_srgb,var(--background)_85%,transparent)] backdrop-blur"
            : "border-transparent bg-transparent"
        )}
      >
        <div
          className={cn(
            "mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8",
            "nd-nav-row"
          )}
        >
          <Link
            href={isAuthenticated ? "/dashboard" : "/"}
            className="nd-title inline-flex select-none items-center gap-2.5 text-[var(--foreground)] max-[400px]:gap-2"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a 4 KB SVG */}
            <img src="/favicon.svg" alt="" width={32} height={32} />
            DEVTRACK
          </Link>

          {/* Counted up by the landing's stage (stage.ts) as you scroll. */}
          {isLanding && (
            <div id="nd-score" className="nd-score" aria-hidden="true">
              <span data-value="">0000</span>
              <span data-name="">bronze</span>
              <span data-bar="" />
            </div>
          )}

          <nav
            className="hidden items-center gap-1 md:flex"
            aria-label={t("main")}
          >
            {navItems.map((item) => {
              const active = isActivePath(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={(e) => handleAnchorClick(e, item.href)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "px-3 py-1.5 transition-colors",
                    "text-base",
                    active
                      ? "text-[var(--accent)]"
                      : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden shrink-0 items-center gap-2 md:flex">
            {primaryAction}
          </div>

          <div className="flex shrink-0 items-center gap-2 md:hidden">
            {/* The landing's first screen has its own, and so has the menu. */}
            {!isAuthenticated && !isLanding && !mobileOpen && (
              <Link
                href={signIn}
                className="px-btn px-btn-sm !min-h-[44px] !px-2 !text-[22px] max-[359px]:!hidden"
              >
                {t("signInShort")}
              </Link>
            )}
            <button
              ref={toggleRef}
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              className="nd-line nd-menu-btn inline-flex items-center gap-2 uppercase transition-transform active:translate-y-0.5 focus-visible:outline-none md:hidden"
              aria-expanded={mobileOpen}
              aria-controls="app-mobile-nav"
              aria-label={mobileOpen ? t("closeMenu") : t("openMenu")}
            >
              {mobileOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
              <span aria-hidden="true">
                {mobileOpen
                  ? t("mobileMenu.closeButton")
                  : t("mobileMenu.menuButton")}
              </span>
            </button>
          </div>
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
          className="nd-nav-menu fixed inset-x-0 bottom-0 top-14 z-50 md:hidden"
        >
          {/* Tapping outside the panel closes it. */}
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => setMobileOpen(false)}
            className="mobile-menu-backdrop absolute inset-0 h-full w-full cursor-default bg-black/55 backdrop-blur-[2px]"
          />
          <div
            ref={panelRef}
            className="mobile-menu-panel px-grid-bg relative max-h-full overflow-y-auto overscroll-contain border-b-4 border-[var(--accent)] bg-[var(--background)] px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4"
          >
            <StripMenu
              label={t("main")}
              onNavigate={handleAnchorClick}
              strips={STAGES.map((stage) => ({
                ...stage,
                label: t(`mobileMenu.stages.${stage.id}.label`),
                blurb: t(`mobileMenu.stages.${stage.id}.blurb`),
                active: isActivePath(pathname, stage.href),
              }))}
            >
              <Link
                href={isAuthenticated ? "/dashboard" : signIn}
                className="nd-btn"
              >
                {isAuthenticated ? t("openDashboard") : t("signInCta")}
              </Link>
              <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                {t("mobileMenu.starOnGitHub")}
              </a>
            </StripMenu>
          </div>
        </div>
      )}
    </>
  );
}
