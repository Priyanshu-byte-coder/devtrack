"use client";

import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  useUserSettings,
  updateCachedUserSettings,
} from "@/hooks/useUserSettings";
import AccountToggle from "@/components/AccountToggle";
import KeyboardShortcuts from "@/components/KeyboardShortcuts";
import NotificationBell from "@/components/NotificationBell";
import OnboardingTour from "@/components/OnboardingTour";
import BoardWelcome from "@/components/dashboard/BoardWelcome";
import PlacePrompt from "@/components/dashboard/PlacePrompt";
import SyncDataButton from "@/components/SyncDataButton";
import ThemeSwitch from "@/components/theme/ThemeSwitch";
import AccountMenu from "@/components/shell/AccountMenu";
import Brand from "@/components/shell/Brand";
import MobileTabBar from "@/components/shell/MobileTabBar";
import PhoneMenu from "@/components/shell/PhoneMenu";
import Sidebar from "@/components/shell/Sidebar";
import { activeSection } from "@/components/shell/nav";
import { DashboardWidgetA11yProvider } from "@/components/dashboard/DashboardWidgetA11yContext";
import { cn } from "@/lib/utils";
import "./shell.css";

/**
 * Signed-in app frame: the side panel (a full-screen menu on phones), a slim
 * top bar and the phone tab bar. Every dashboard tab renders inside it.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const { data: settings } = useUserSettings({ enabled: !!session });

  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useEffect(closeMenu, [pathname, closeMenu]);

  const isPublic = settings?.is_public === true;
  const onLeaderboard = isPublic && settings?.leaderboard_opt_in === true;
  const seenOnboarding = settings?.seen_onboarding === true;
  const publicSince =
    typeof settings?.public_since === "string" ? settings.public_since : null;
  const publicLogin = isPublic ? (session?.githubLogin ?? null) : null;

  return (
    <div className={cn("app-shell", activeSection(pathname)?.accent)}>
      <Sidebar pathname={pathname} publicLogin={publicLogin} />

      <div className="lg:pl-60">
        <header
          role="banner"
          // Linked account names and notifications show up here too.
          data-clarity-mask="True"
          className="dash-top"
        >
          <Brand className="lg:hidden" />
          <div className="dash-top__accounts">
            <AccountToggle />
          </div>
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <SyncDataButton />
            <div className="hidden sm:block">
              <KeyboardShortcuts />
            </div>
            <ThemeSwitch />
            <NotificationBell />
            <AccountMenu publicLogin={publicLogin} />
          </div>
        </header>

        <main
          id="dashboard-main"
          // Private repository names live here: keep them out of Clarity
          // session replays (see ClarityScript).
          data-clarity-mask="True"
          className="nd-frame"
        >
          {onLeaderboard && pathname.startsWith("/dashboard") && (
            <BoardWelcome
              publicSince={publicSince}
              onHidden={() =>
                updateCachedUserSettings((prev) =>
                  prev
                    ? { ...prev, is_public: false, leaderboard_opt_in: false }
                    : prev
                )
              }
            />
          )}
          {onLeaderboard &&
            pathname.startsWith("/dashboard") &&
            // Settings is where it sends people; don't repeat it there.
            !pathname.startsWith("/dashboard/settings") && (
              <PlacePrompt publicSince={publicSince} />
            )}
          <DashboardWidgetA11yProvider>{children}</DashboardWidgetA11yProvider>
        </main>
      </div>

      <MobileTabBar
        pathname={pathname}
        menuOpen={menuOpen}
        onMenu={() => setMenuOpen(true)}
      />
      {menuOpen && <PhoneMenu pathname={pathname} onClose={closeMenu} />}

      {settings && !seenOnboarding && <OnboardingTour />}
    </div>
  );
}
