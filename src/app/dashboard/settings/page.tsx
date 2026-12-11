"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import ConfirmModal from "@/components/ConfirmModal";
import PrivacySettings from "@/components/PrivacySettings";
import PageHeader from "@/components/shell/PageHeader";
import WebhookManager from "@/components/webhook/WebhookManager";
import {
  AccountsSection,
  AppearanceSection,
  DiscordSection,
  EmailDigestSection,
  LanguageSection,
  LeaderboardSection,
  NotificationsSection,
  OrganizationsSection,
  ProfileSection,
  SettingsNav,
  SpotlightSection,
  type SettingsNavItem,
} from "@/components/settings";
import {
  useUserSettings,
  updateCachedUserSettings,
  type UserSettings,
} from "@/hooks/useUserSettings";

function getStatusMessage(
  success: string | null,
  error: string | null
): { kind: "success" | "error"; message: string } | null {
  if (success === "account_linked") {
    return { kind: "success", message: "Account linked successfully" };
  }
  if (!error) return null;
  if (error === "already_linked") {
    return { kind: "error", message: "This account is already linked" };
  }
  if (error === "cannot_link_primary_account") {
    return { kind: "error", message: "You cannot link your primary account" };
  }
  if (error === "invalid_state") {
    return {
      kind: "error",
      message: "Link failed: invalid state. Please try again.",
    };
  }
  if (error === "oauth_cancelled") {
    return { kind: "error", message: "Account linking was cancelled" };
  }
  if (error === "rate_limited") {
    return {
      kind: "error",
      message:
        "GitHub API rate limit reached. Please try again in a few minutes.",
    };
  }
  if (error === "token_exchange_failed") {
    return {
      kind: "error",
      message: "GitHub authorization failed. Please try again.",
    };
  }
  if (error === "github_profile_failed") {
    return {
      kind: "error",
      message: "Could not fetch GitHub profile. Please try again.",
    };
  }
  if (error === "user_not_found") {
    return { kind: "error", message: "User not found. Please sign in again." };
  }
  if (error === "insert_failed") {
    return {
      kind: "error",
      message: "Failed to save account. Please try again.",
    };
  }
  return {
    kind: "error",
    message: "Account linking failed. Please try again.",
  };
}

const SETTINGS_SECTIONS: SettingsNavItem[] = [
  { id: "settings-profile", label: "Profile" },
  { id: "settings-appearance", label: "Appearance" },
  { id: "settings-language", label: "Language" },
  { id: "settings-leaderboard", label: "Leaderboard" },
  { id: "settings-spotlight", label: "Spotlight" },
  { id: "settings-digest", label: "Email digest" },
  { id: "settings-notifications", label: "Notifications" },
  { id: "settings-accounts", label: "Accounts" },
  { id: "settings-organizations", label: "Organizations" },
  { id: "settings-discord", label: "Discord" },
  { id: "settings-privacy", label: "Privacy & data" },
  { id: "settings-webhooks", label: "Webhooks" },
];

function SettingsPageFallback() {
  return (
    <div className="min-h-screen bg-[var(--background)] p-4 md:p-8 text-[var(--foreground)] transition-colors">
      <div className="max-w-2xl mx-auto">
        <div className="px-frame bg-[var(--card)] p-6">
          <h1 className="mb-4 text-3xl font-bold text-[var(--foreground)]">
            Settings
          </h1>
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 bg-[var(--card-muted)] rounded animate-pulse"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function SettingsPageContent() {
  const t = useTranslations("settings");
  const { data: session, status } = useSession();
  const searchParams = useSearchParams();
  const router = useRouter();

  const { data: settingsData, loading } = useUserSettings({
    enabled: status === "authenticated",
  });
  const [settings, setSettings] = useState<UserSettings | null>(null);

  useEffect(() => {
    if (settingsData) {
      setSettings(settingsData);
    }
  }, [settingsData]);

  const [isDirty, setIsDirty] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [pendingPath, setPendingPath] = useState<string | null>(null);

  const statusMessage = useMemo(
    () =>
      getStatusMessage(searchParams.get("success"), searchParams.get("error")),
    [searchParams]
  );

  const publicProfileUsername =
    session?.githubLogin ?? settings?.github_login ?? "";
  const [origin, setOrigin] = useState("https://devtrack.live");
  useEffect(() => setOrigin(window.location.origin), []);

  // Handle beforeunload to warn about unsaved changes (Browser Default)
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  // Intercept in-app navigation
  useEffect(() => {
    const handleAnchorClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const anchor = target.closest("a");

      if (anchor && isDirty) {
        const href = anchor.getAttribute("href");
        if (
          href &&
          !href.startsWith("#") &&
          !anchor.hasAttribute("download") &&
          !href.startsWith("http")
        ) {
          e.preventDefault();
          e.stopPropagation();
          setPendingPath(href);
          setShowConfirmModal(true);
        }
      }
    };

    const handlePopState = () => {
      if (isDirty) {
        setPendingPath("BACK");
        setShowConfirmModal(true);
        window.history.pushState(null, "", window.location.href);
      }
    };

    window.addEventListener("click", handleAnchorClick, true);
    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("click", handleAnchorClick, true);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [isDirty]);

  const handleConfirmLeave = () => {
    setIsDirty(false);
    setShowConfirmModal(false);
    if (pendingPath === "BACK") {
      window.history.back();
    } else if (pendingPath) {
      router.push(pendingPath);
    }
  };

  const handleCancelLeave = () => {
    setShowConfirmModal(false);
    setPendingPath(null);
  };

  // Redirect to signin if not authenticated
  useEffect(() => {
    if (status === "unauthenticated") {
      redirect("/");
    }
  }, [status]);

  const handleUpdateSettings = (updated: UserSettings) => {
    setSettings(updated);
    updateCachedUserSettings(updated);
  };

  if (status === "loading" || loading) {
    return <SettingsPageFallback />;
  }

  if (!settings) {
    return (
      <div className="min-h-screen bg-[var(--background)] p-4 md:p-8 text-[var(--foreground)] transition-colors">
        <div className="max-w-2xl mx-auto">
          <p className="text-[var(--muted-foreground)]">
            Failed to load settings.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Settings"
        description="Manage your profile and preferences."
      />
      <div className="lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-8">
        <SettingsNav items={SETTINGS_SECTIONS} />
        <div className="min-w-0 max-w-3xl">
          {statusMessage && (
            <div
              className={`mb-6 rounded-xl border p-4 text-sm ${
                statusMessage.kind === "success"
                  ? "border-success/30 bg-success/10 text-[var(--success)]"
                  : "border-destructive/30 bg-destructive/10 text-[var(--error)]"
              }`}
            >
              {statusMessage.message}
            </div>
          )}

          <ProfileSection
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            isDirty={isDirty}
            setIsDirty={setIsDirty}
            publicProfileUsername={publicProfileUsername}
            origin={origin}
          />

          <AppearanceSection />

          <LanguageSection
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
          />

          <LeaderboardSection
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
          />

          <SpotlightSection
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            status={status}
          />

          <EmailDigestSection
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
          />

          <NotificationsSection
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
          />

          <AccountsSection />

          <OrganizationsSection />

          <DiscordSection
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            isDirty={isDirty}
            setIsDirty={setIsDirty}
          />

          <div id="settings-privacy" className="scroll-mt-24">
            <PrivacySettings />
          </div>

          <div id="settings-webhooks" className="mt-6 scroll-mt-24">
            <WebhookManager />
          </div>

          <ConfirmModal
            isOpen={showConfirmModal}
            title={t("unsavedTitle")}
            message={t("unsavedMessage")}
            confirmLabel={t("leaveAnyway")}
            cancelLabel={t("stayAndSave")}
            onConfirm={handleConfirmLeave}
            onCancel={handleCancelLeave}
          />
        </div>
      </div>
    </>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<SettingsPageFallback />}>
      <SettingsPageContent />
    </Suspense>
  );
}
