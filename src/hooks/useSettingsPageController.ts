"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { redirect, useSearchParams, useRouter } from "next/navigation";
import { useHeatmapTheme } from "@/hooks/useHeatmapTheme";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { type AppLocale } from "@/i18n/config";
import { getStatusMessage } from "@/components/settings/statusMessages";
import type { LinkedAccount, UserSettings } from "@/components/settings/types";

interface AccountsResponse {
  accounts: LinkedAccount[];
}

/**
 * Loads the signed-in user's settings once and owns every piece of Settings
 * page state and every save handler. The page itself only lays the sections
 * out and passes these values down to them.
 */
export function useSettingsPageController() {
  const t = useTranslations("settings");
  const common = useTranslations("common");
  const activeLocale = useLocale() as AppLocale;
  const { data: session, status } = useSession();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [linkedAccounts, setLinkedAccounts] = useState<LinkedAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [settingsLoadAttempt, setSettingsLoadAttempt] = useState(0);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState<string | null>(null);
  const [webhookSaving, setWebhookSaving] = useState(false);
  const { copy: copyText, isCopied } = useCopyToClipboard();
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [removingAccountId, setRemovingAccountId] = useState<string | null>(
    null
  );
  const [bioDraft, setBioDraft] = useState("");
  const [showBioPreview, setShowBioPreview] = useState(false);
  const [savingBio, setSavingBio] = useState(false);
  const [discordWebhook, setDiscordWebhook] = useState("");
  const [timezone, setTimezone] = useState("");
  const [savingDiscord, setSavingDiscord] = useState(false);
  const [preferredLocale, setPreferredLocale] =
    useState<AppLocale>(activeLocale);
  const [savingLanguage, setSavingLanguage] = useState(false);
  const [testingDiscord, setTestingDiscord] = useState(false);
  const [discordMutedUntil, setDiscordMutedUntil] = useState<string | null>(
    null
  );
  const [muteDuration, setMuteDuration] = useState<number>(1);

  // GitHub Orgs States
  const [orgAccounts, setOrgAccounts] = useState<any[]>([]);
  const [orgsConfig, setOrgsConfig] = useState<Record<string, boolean>>({});
  const [loadingOrgs, setLoadingOrgs] = useState(true);
  const [orgsLoadFailed, setOrgsLoadFailed] = useState(false);
  const [savingOrgs, setSavingOrgs] = useState(false);
  const orgSaveInFlight = useRef(false);
  const [isDirty, setIsDirty] = useState(false);
  const [publicWidgets, setPublicWidgets] = useState<string[]>([
    "streak",
    "contributions",
    "opensource",
  ]);
  const [savingWidgets, setSavingWidgets] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [pendingPath, setPendingPath] = useState<string | null>(null);

  // Spotlight Repos States
  const [userRepos, setUserRepos] = useState<string[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [repoSearchQuery, setRepoSearchQuery] = useState("");

  const statusMessage = useMemo(
    () =>
      getStatusMessage(searchParams.get("success"), searchParams.get("error")),
    [searchParams]
  );

  const publicProfileUsername =
    session?.githubLogin ?? settings?.github_login ?? "";
  const [origin, setOrigin] = useState("https://devtrack.live");
  useEffect(() => setOrigin(window.location.origin), []);
  const profileUrl = useMemo(
    () =>
      publicProfileUsername
        ? `${origin}/u/${encodeURIComponent(publicProfileUsername)}`
        : "",
    [origin, publicProfileUsername]
  );

  const { theme, setTheme } = useHeatmapTheme();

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
        // Only intercept internal links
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
        // We can't easily prevent popstate without a prompt
        // but we can alert the user.
        setPendingPath("BACK");
        setShowConfirmModal(true);
        // Push state back to prevent the URL from changing immediately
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
    setIsDirty(false); // Clear dirty state so we can navigate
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

  // Load settings on mount, locale changes, or an explicit retry.
  useEffect(() => {
    if (status !== "authenticated" || !session?.githubLogin) {
      return;
    }

    const controller = new AbortController();

    async function loadSettings() {
      try {
        const res = await fetch("/api/user/settings", {
          signal: controller.signal,
        });
        if (!res.ok) return;

        const data = await res.json();
        if (controller.signal.aborted) return;
        setSettings(data);
        setBioDraft(data.bio ?? "");
        setDiscordWebhook(data.discord_webhook_url || "");
        setTimezone(data.timezone || "UTC");
        setDiscordMutedUntil(data.discord_muted_until ?? null);
        setWebhookUrl(data.webhook_url ?? null);
        setPublicWidgets(
          data.public_widgets ?? ["streak", "contributions", "opensource"]
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error("Failed to load settings:", error);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadSettings();
    return () => controller.abort();
  }, [activeLocale, session?.githubLogin, settingsLoadAttempt, status]);

  const handleSaveLanguage = async (value: AppLocale) => {
    if (!settings) return;

    setPreferredLocale(value);
    setSavingLanguage(true);

    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferred_locale: value }),
      });

      if (res.ok) {
        const updated = await res.json();
        setSettings(updated);
        setPreferredLocale(updated.preferred_locale || value);
        toast.success(t("languageSaved"));
        router.refresh();
      } else {
        const err = await res.json();
        toast.error(err.error || t("languageSaveFailed"));
      }
    } catch {
      toast.error(t("languageSaveFailed"));
    } finally {
      setSavingLanguage(false);
    }
  };

  // Load organizations on mount
  useEffect(() => {
    if (status !== "authenticated") return;
    async function loadOrgs() {
      try {
        setLoadingOrgs(true);
        setOrgsLoadFailed(false);
        const res = await fetch("/api/user/orgs");
        if (!res.ok) throw new Error("Failed to load organizations");
        const data = await res.json();
        setOrgAccounts(data.accounts || []);
        setOrgsConfig(data.config || {});
      } catch (err) {
        setOrgsLoadFailed(true);
        console.error("Failed to load organizations:", err);
      } finally {
        setLoadingOrgs(false);
      }
    }
    loadOrgs();
  }, [status]);

  const handleToggleOrg = async (orgLogin: string, enabled: boolean) => {
    // The API replaces the entire config. Do not overlap writes from this panel.
    if (orgSaveInFlight.current || orgsLoadFailed || loadingOrgs) return;
    orgSaveInFlight.current = true;
    setSavingOrgs(true);
    const newConfig = { ...orgsConfig, [orgLogin]: enabled };
    try {
      const res = await fetch("/api/user/orgs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: newConfig }),
      });
      if (res.ok) {
        setOrgsConfig(newConfig);
        toast.success(
          `Organization ${orgLogin} sync ${enabled ? "enabled" : "disabled"}.`
        );
      } else {
        toast.error("Failed to update organization sync settings.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Error updating organization settings.");
    } finally {
      orgSaveInFlight.current = false;
      setSavingOrgs(false);
    }
  };

  // Load active repos for spotlight pinning
  useEffect(() => {
    if (status !== "authenticated") return;
    setLoadingRepos(true);
    fetch("/api/metrics/repos?days=90")
      .then((r) => {
        if (!r.ok) throw new Error("Failed to load user repos");
        return r.json();
      })
      .then((d) => {
        const names = (d.repos ?? []).map((r: any) => r.name);
        setUserRepos(names);
      })
      .catch((err) => console.error("Failed to load user repos:", err))
      .finally(() => setLoadingRepos(false));
  }, [status]);

  const handleUpdatePinnedRepos = async (newPins: string[]) => {
    if (!settings) return;
    setSaving(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned_repos: newPins }),
      });
      if (res.ok) {
        const updated = await res.json();
        setSettings(updated);
        toast.success("Spotlight repositories updated successfully!");
      } else {
        toast.error("Failed to update spotlight repositories.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Error updating spotlight repositories.");
    } finally {
      setSaving(false);
    }
  };

  const handlePinRepo = async (repoName: string) => {
    if (!settings) return;
    const currentPins = settings.pinned_repos || [];
    if (currentPins.includes(repoName)) return;
    if (currentPins.length >= 3) {
      toast.error("Maximum 3 pinned repositories allowed!");
      return;
    }

    const updatedPins = [...currentPins, repoName];
    await handleUpdatePinnedRepos(updatedPins);
  };

  const handleUnpinRepo = async (repoName: string) => {
    if (!settings) return;
    const currentPins = settings.pinned_repos || [];
    const updatedPins = currentPins.filter((name) => name !== repoName);
    await handleUpdatePinnedRepos(updatedPins);
  };

  const handleMovePin = async (index: number, direction: "up" | "down") => {
    if (!settings) return;
    const currentPins = [...(settings.pinned_repos || [])];
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= currentPins.length) return;

    // Swap elements
    const temp = currentPins[index];
    currentPins[index] = currentPins[targetIndex];
    currentPins[targetIndex] = temp;

    await handleUpdatePinnedRepos(currentPins);
  };

  useEffect(() => {
    if (status !== "authenticated" || !session?.githubLogin) {
      return;
    }

    async function loadLinkedAccounts() {
      setAccountsError(null);
      try {
        const res = await fetch("/api/user/github-accounts");
        if (res.status === 403) {
          setAccountsError(
            "GitHub API rate limit reached. Please try again in a few minutes."
          );
          setLinkedAccounts([]);
          return;
        }
        if (!res.ok) {
          setAccountsError(
            "Failed to load linked accounts. Please refresh the page."
          );
          setLinkedAccounts([]);
          return;
        }

        const data = (await res.json()) as AccountsResponse;
        setLinkedAccounts(data.accounts ?? []);
      } catch (error) {
        console.error("Failed to load linked accounts:", error);
        setAccountsError(
          "Failed to load linked accounts. Please refresh the page."
        );
        setLinkedAccounts([]);
      } finally {
        setAccountsLoading(false);
      }
    }

    loadLinkedAccounts();
  }, [session, status]);

  const handleTogglePublic = async (value: boolean) => {
    if (!settings) return;

    setSaving(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_public: value }),
      });

      if (res.ok) {
        const updated = await res.json();
        setSettings(updated);
      } else {
        console.error("Failed to update settings");
        toast.error("Failed to update public profile setting");
      }
    } catch (error) {
      console.error("Error updating settings:", error);
      toast.error("Failed to update public profile setting");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLeaderboard = async (value: boolean) => {
    if (!settings) return;

    setSaving(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leaderboard_opt_in: value }),
      });

      if (res.ok) {
        const updated = await res.json();
        setSettings(updated);
      } else {
        console.error("Failed to update leaderboard setting");
      }
    } catch (error) {
      console.error("Error updating leaderboard setting:", error);
      toast.error("Failed to update leaderboard setting");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleWeeklyDigest = async (value: boolean) => {
    if (!settings) return;

    setSaving(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekly_digest_opt_in: value }),
      });

      if (res.ok) {
        const updated = await res.json();
        setSettings(updated);
      } else {
        console.error("Failed to update weekly digest setting");
      }
    } catch (error) {
      console.error("Error updating weekly digest setting:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleWidget = (key: string, checked: boolean) => {
    setPublicWidgets((prev) =>
      checked ? [...prev, key] : prev.filter((w) => w !== key)
    );
    setIsDirty(true);
  };

  const handleSaveWidgets = async () => {
    if (!settings) return;
    setSavingWidgets(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ public_widgets: publicWidgets }),
      });
      if (res.ok) {
        const updated = await res.json();
        setSettings(updated);
        setPublicWidgets(
          updated.public_widgets ?? ["streak", "contributions", "opensource"]
        );
        setIsDirty(false);
        toast.success("Widget visibility saved!");
      } else {
        toast.error("Failed to save widget settings.");
      }
    } catch {
      toast.error("Failed to save widget settings.");
    } finally {
      setSavingWidgets(false);
    }
  };

  const handleSaveBio = async () => {
    if (!settings || bioDraft.length > 500) return;

    setSavingBio(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bio: bioDraft }),
      });

      if (res.ok) {
        const updated = await res.json();
        setSettings(updated);
        setBioDraft(updated.bio ?? "");
        setIsDirty(false);
        toast.success("Bio saved successfully!");
      } else {
        const errorData = await res.json();
        toast.error(errorData.error || "Failed to update bio");
      }
    } catch (error) {
      console.error("Error updating bio:", error);
      toast.error("Failed to update bio");
    } finally {
      setSavingBio(false);
    }
  };

  const handleSaveDiscord = async () => {
    if (!settings) return;
    setSavingDiscord(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          discord_webhook_url: discordWebhook,
          timezone,
          discord_muted_until: discordMutedUntil,
        }),
      });
      if (res.ok) {
        const updated = await res.json();
        setSettings(updated);
        setIsDirty(false);
        toast.success(
          discordWebhook === ""
            ? "Discord Webhook removed"
            : "Discord settings saved successfully!"
        );
      } else {
        const errorData = await res.json();
        toast.error(errorData.error || "Failed to update Discord settings");
      }
    } catch (error) {
      console.error("Error updating Discord settings:", error);
      toast.error("Failed to update Discord settings");
    } finally {
      setSavingDiscord(false);
    }
  };

  const handleTestDiscord = async () => {
    if (!discordWebhook) {
      toast.error("Please enter a Webhook URL first");
      return;
    }
    setTestingDiscord(true);
    try {
      const res = await fetch("/api/user/settings/discord-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webhookUrl: discordWebhook }),
      });
      if (res.ok) {
        toast.success("Test notification sent! Check your Discord server.");
      } else {
        const errorData = await res.json();
        toast.error(errorData.error || "Failed to send test notification");
      }
    } catch (error) {
      console.error("Error sending test notification:", error);
      toast.error("Failed to send test notification");
    } finally {
      setTestingDiscord(false);
    }
  };

  const handleMuteDiscord = async () => {
    if (!settings) return;
    const dayLabel = muteDuration === 1 ? "day" : "days";
    const mutedUntil = new Date();
    mutedUntil.setDate(mutedUntil.getDate() + muteDuration);
    setSavingDiscord(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ discord_muted_until: mutedUntil.toISOString() }),
      });
      if (res.ok) {
        const updated = await res.json();
        setSettings(updated);
        setDiscordMutedUntil(updated.discord_muted_until);
        setIsDirty(false);
        toast.success(
          "Discord notifications muted for " + muteDuration + " " + dayLabel
        );
      } else {
        const err = await res.json();
        toast.error(err.error || "Failed to mute notifications");
      }
    } catch (_err) {
      console.error("mute error", _err);
      toast.error("Failed to mute notifications");
    } finally {
      setSavingDiscord(false);
    }
  };

  const handleUnmuteDiscord = async () => {
    if (!settings) return;
    setSavingDiscord(true);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ discord_muted_until: null }),
      });
      const updated = await res.json();
      if (!res.ok) {
        toast.error(updated.error || "Failed to unmute notifications");
        return;
      }
      setSettings(updated);
      setDiscordMutedUntil(null);
      setIsDirty(false);
      toast.success("Discord notifications unmuted");
    } catch (_err) {
      console.error("unmute error", _err);
      toast.error("Failed to unmute notifications");
    } finally {
      setSavingDiscord(false);
    }
  };

  const copyShareLink = async () => {
    if (!profileUrl) return;

    if (await copyText(profileUrl)) {
      toast.success("Link copied successfully!");
    } else {
      toast.error("Failed to copy profile URL");
    }
  };

  const handleRemoveAccount = async (githubId: string) => {
    setRemoveError(null);
    setRemovingAccountId(githubId);

    try {
      const res = await fetch(`/api/user/github-accounts/${githubId}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setRemoveError(data.error ?? "Failed to remove account");
        return;
      }

      setLinkedAccounts((current) =>
        current.filter((account) => account.githubId !== githubId)
      );
    } catch (error) {
      console.error("Failed to remove account:", error);
      setRemoveError("Failed to remove account");
      toast.error("Failed to remove account");
    } finally {
      setRemovingAccountId(null);
    }
  };

  return {
    t,
    status,
    loading,
    settings,
    setSettings,
    setLoading,
    setSettingsLoadAttempt,
    statusMessage,
    accountsError,
    accountsLoading,
    bioDraft,
    copyShareLink,
    discordMutedUntil,
    discordWebhook,
    handleCancelLeave,
    handleConfirmLeave,
    handleMovePin,
    handleMuteDiscord,
    handlePinRepo,
    handleRemoveAccount,
    handleSaveBio,
    handleSaveDiscord,
    handleSaveLanguage,
    handleSaveWidgets,
    handleTestDiscord,
    handleToggleLeaderboard,
    handleToggleOrg,
    handleTogglePublic,
    handleToggleWeeklyDigest,
    handleToggleWidget,
    handleUnmuteDiscord,
    handleUnpinRepo,
    isCopied,
    isDirty,
    linkedAccounts,
    loadingOrgs,
    loadingRepos,
    muteDuration,
    orgAccounts,
    orgsConfig,
    orgsLoadFailed,
    preferredLocale,
    profileUrl,
    publicWidgets,
    removeError,
    removingAccountId,
    repoSearchQuery,
    saving,
    savingBio,
    savingDiscord,
    savingLanguage,
    savingOrgs,
    savingWidgets,
    setBioDraft,
    setDiscordWebhook,
    setIsDirty,
    setMuteDuration,
    setRepoSearchQuery,
    setSaving,
    setShowBioPreview,
    setTheme,
    setTimezone,
    setWebhookSaving,
    setWebhookUrl,
    showBioPreview,
    showConfirmModal,
    testingDiscord,
    theme,
    timezone,
    userRepos,
    webhookSaving,
    webhookUrl,
  };
}
