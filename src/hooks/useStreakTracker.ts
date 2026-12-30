"use client";
import {
  registerDashboardRefresh,
  waitForRefreshes,
} from "@/lib/dashboard-sync";
import SectionHeader from "@/components/SectionHeader";
import { useCallback, useEffect, useState, useRef } from "react";
import { useAccount } from "@/components/AccountContext";
import { useDashboardWidgetA11y } from "@/components/dashboard/DashboardWidgetA11yContext";
import { useCountUp } from "@/hooks/useCountUp";
import StreakMilestoneBanner from "@/components/StreakMilestoneBanner";
import { useHeatmapTheme } from "@/hooks/useHeatmapTheme";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { toast } from "sonner";
import {
  Flame,
  Trophy,
  Calendar,
  Zap,
  Copy,
  CheckCircle,
  Medal,
  Star,
  Sparkles,
} from "lucide-react";
import ConfirmModal from "@/components/ConfirmModal";
import { SkeletonBlock } from "@/components/WidgetSkeleton";
import { dateDiffDays } from "@/lib/date-utils";

const DATA_WINDOW_DAYS = 90;
const dataWindowLabel = `Last ${DATA_WINDOW_DAYS} days`;

function getBrowserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function countActiveDaysInWindow(
  contributionMap: Record<string, number> | undefined,
  freezeDates: string[],
  windowDays: number
): number {
  const timeZone = getBrowserTimeZone();
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const activeSet = new Set<string>();
  if (contributionMap) {
    for (const [date, count] of Object.entries(contributionMap)) {
      if (count > 0) activeSet.add(date);
    }
  }
  for (const date of freezeDates) {
    activeSet.add(date);
  }

  let count = 0;
  for (const date of activeSet) {
    const diff = dateDiffDays(date, today);
    if (diff >= 0 && diff < windowDays) {
      count += 1;
    }
  }
  return count;
}

function buildStreakUrl(accountId: string | null): string {
  const params = new URLSearchParams({
    timezone: getBrowserTimeZone(),
  });
  if (accountId !== null) params.set("accountId", accountId);
  return `/api/metrics/streak?${params.toString()}`;
}

function buildFreezeUrl(): string {
  const params = new URLSearchParams({
    timezone: getBrowserTimeZone(),
  });
  return `/api/streak/freeze?${params.toString()}`;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  return (await response.json()) as T;
}

const STREAK_MILESTONES = [7, 30, 50, 100, 200, 365];

interface StreakData {
  complete?: boolean;
  partialReason?: string;
  current: number;
  longest: number;
  lastCommitDate: string | null;
  totalActiveDays: number;
  activeDays90d?: number;
  freezeDates: string[];
}

interface ContributionData {
  days: number;
  total: number;
  data: Record<string, number>;
}

interface FreezeData {
  hasFreeze: boolean;
  freezeDate?: string | null;
  /** First day (YYYY-MM-DD) a new freeze may be created; null when allowed now. */
  nextAvailable?: string | null;
}

type Translate = (key: string, values?: Record<string, string>) => string;

/** English for the messages in `hq.streak`, for callers without a translator. */
const PLAIN = {
  loadFailed:
    "We couldn't load your streak data right now. Please try again in a moment.",
  freezeOn: "Streak freeze activated for today!",
  freezeFailed: "Failed to activate streak freeze.",
  freezeCancelFailed: "Failed to cancel streak freeze.",
  copyTitle: "🔥 DevTrack Stats",
  copyCurrent: "Current streak: {days} days",
  copyLongest: "Longest streak: {days} days",
  copyActive: "Active days: {days}",
  copied: "Streak stats copied to clipboard!",
  copyFailed: "Failed to copy streak stats.",
  pictureFailed: "Couldn't make the picture. Please try again in a moment.",
};
type Say = (key: keyof typeof PLAIN, values?: Record<string, number>) => string;

const sayPlainly: Say = (key, values) =>
  PLAIN[key].replace("{days}", String(values?.days));

export interface UseStreakTrackerOptions {
  /** `useTranslations("dashboard")` from the caller; English fallbacks are used without it. */
  t?: Translate;
  /** `useTranslations("hq")` under `streak`, the same way. */
  say?: Say;
  locale?: string;
}

/** Formats a "YYYY-MM-DD" calendar date without shifting it across timezones. */
export function formatFreezeDate(day: string, locale?: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, date)));
}

export function useStreakTracker({
  t,
  say = sayPlainly,
  locale,
}: UseStreakTrackerOptions = {}) {
  const { selectedAccount } = useAccount();
  const selectedAccountRef = useRef(selectedAccount);
  useEffect(() => {
    selectedAccountRef.current = selectedAccount;
  }, [selectedAccount]);
  const [data, setData] = useState<StreakData | null>(null);
  const [contributionData, setContributionData] =
    useState<ContributionData | null>(null);
  const [freezeDates, setFreezeDates] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [dismissedMilestones, setDismissedMilestones] = useState<number[]>([]);
  const [lastCelebratedMilestone, setLastCelebratedMilestone] =
    useState<number>(0);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [minutesAgo, setMinutesAgo] = useState(0);
  const { copy, isCopied } = useCopyToClipboard();
  const copied = isCopied();
  const [error, setError] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(new Date());
  const [freeze, setFreeze] = useState<FreezeData | null>(null);
  const [freezeLoading, setFreezeLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [showFreezeConfirm, setShowFreezeConfirm] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);

  const activeDaysInWindow =
    typeof data?.activeDays90d === "number"
      ? data.activeDays90d
      : data
        ? countActiveDaysInWindow(
            contributionData?.data,
            freezeDates,
            DATA_WINDOW_DAYS
          )
        : 0;

  const animatedCurrent = useCountUp(data?.current ?? 0);
  const animatedLongest = useCountUp(data?.longest ?? 0);
  const animatedActiveDays = useCountUp(activeDaysInWindow);

  const handleDownload = useCallback(async () => {
    if (!data) return;
    try {
      setIsDownloading(true);
      const { streakCardPng } = await import("@/lib/gamification/streak-image");
      const dataUrl = await streakCardPng({
        current: data.current,
        longest: data.longest,
        activeDays: data.totalActiveDays,
      });
      const link = document.createElement("a");
      link.download = "devtrack-streak.png";
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error("Failed to generate image", err);
      toast.error(say("pictureFailed"));
    } finally {
      setIsDownloading(false);
    }
  }, [data, say]);

  const fetchStreakRequest = useRef(0);
  const fetchStreak = useCallback(
    async (sync = false) => {
      const request = ++fetchStreakRequest.current;
      setLoading(true);
      setError(false);

      try {
        const timezone = getBrowserTimeZone();
        const streakUrl = buildStreakUrl(selectedAccount);
        const contributionUrl =
          selectedAccount !== null
            ? `/api/metrics/contributions?days=365&accountId=${encodeURIComponent(selectedAccount)}&timezone=${encodeURIComponent(timezone)}`
            : `/api/metrics/contributions?days=365&timezone=${encodeURIComponent(timezone)}`;
        const [streakRes, contributionRes] = await waitForRefreshes([
          fetch(streakUrl),
          fetch(contributionUrl),
        ]);

        if (!streakRes.ok || !contributionRes.ok) {
          throw new Error("Failed to fetch data");
        }

        const streakData = (await streakRes.json()) as StreakData;
        const contribData = (await contributionRes.json()) as ContributionData;

        if (request !== fetchStreakRequest.current) return;
        setData(streakData);
        setContributionData(contribData);
        setFreezeDates(streakData.freezeDates || []);
      } catch (err) {
        if (request === fetchStreakRequest.current) {
          console.error("Failed to fetch streak data:", err);
          setError(true);
        }
        if (sync) throw err;
      } finally {
        if (request === fetchStreakRequest.current) {
          setLoading(false);
          setLastUpdated(new Date());
          setMinutesAgo(0);
        }
      }
    },
    [selectedAccount]
  );

  const fetchFreezeRequest = useRef(0);
  const fetchFreeze = useCallback(async (sync = false) => {
    const request = ++fetchFreezeRequest.current;
    setFreezeLoading(true);
    try {
      const response = await fetch(buildFreezeUrl());
      if (!response.ok) throw new Error("Failed to fetch freeze data");
      const data = (await response.json()) as FreezeData;
      if (request === fetchFreezeRequest.current) setFreeze(data);
    } catch (err) {
      if (request === fetchFreezeRequest.current) {
        console.error("Failed to fetch freeze data:", err);
        setFreeze(null);
      }
      if (sync) throw err;
    } finally {
      if (request === fetchFreezeRequest.current) {
        setFreezeLoading(false);
      }
    }
  }, []);

  useEffect(
    () => registerDashboardRefresh(() => fetchStreak(true)),
    [fetchStreak]
  );
  useEffect(
    () => registerDashboardRefresh(() => fetchFreeze(true)),
    [fetchFreeze]
  );

  useEffect(() => {
    fetchStreak();
    fetchFreeze();
  }, [fetchStreak, fetchFreeze]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.localStorage) return;
    const stored = window.localStorage.getItem("devtrack:dismissed-milestones");

    const storedLastCelebrated = window.localStorage.getItem(
      "devtrack:last-celebrated-milestone"
    );

    if (stored) {
      try {
        setDismissedMilestones(JSON.parse(stored));
      } catch (e) {
        // ignore invalid localStorage data
      }
    }

    if (storedLastCelebrated) {
      setLastCelebratedMilestone(Number(storedLastCelebrated));
    }
  }, []);

  useEffect(() => {
    if (!lastUpdated) return;
    const interval = setInterval(() => {
      const diff = Math.floor((Date.now() - lastUpdated.getTime()) / 60000);
      setMinutesAgo(diff);
    }, 60000);
    return () => clearInterval(interval);
  }, [lastUpdated]);

  // The server has already saved the change, so a failed re-read is not a failed
  // change: fall back to `saved` and keep the last good streak on screen.
  async function refreshAfterFreezeMutation(
    freezeUrl: string,
    saved: FreezeData
  ) {
    const streakRequest = fetchStreakRequest.current;
    const freezeRequest = fetchFreezeRequest.current;
    const [streakResult, freezeResult] = await Promise.allSettled([
      // The account may have been switched while the change was being saved.
      fetchJson<StreakData>(buildStreakUrl(selectedAccountRef.current)),
      fetchJson<FreezeData>(freezeUrl),
    ]);

    // A load that started in the meantime is newer, so let it win.
    if (freezeRequest === fetchFreezeRequest.current) {
      setFreeze(
        freezeResult.status === "fulfilled" ? freezeResult.value : saved
      );
    }
    if (streakRequest !== fetchStreakRequest.current) return;

    if (streakResult.status === "fulfilled") {
      setData(streakResult.value);
      setFreezeDates(streakResult.value.freezeDates || []);
      return;
    }

    console.error(
      "Failed to refresh streak after freeze:",
      streakResult.reason
    );
    if (!saved.hasFreeze) {
      // The calendar draws these, so drop the freeze that was just cancelled.
      const cancelled = freeze?.freezeDate;
      setFreezeDates((dates) => dates.filter((date) => date !== cancelled));
    }
    toast.error(
      t
        ? t("streakTracker.freezeRefreshError")
        : "Your freeze change was saved, but your streak couldn't be refreshed. Please try again in a moment."
    );
  }

  async function handleApplyFreeze() {
    setFreezeLoading(true);
    try {
      const freezeUrl = buildFreezeUrl();
      const res = await fetch(freezeUrl, { method: "POST" });
      if (!res.ok) {
        // Cooldown rejection: show the reason instead of a generic failure.
        if (res.status === 409) {
          const body = (await res.json().catch(() => null)) as {
            code?: string;
            next_available?: string;
          } | null;
          if (body?.code === "freeze_cooldown" && body.next_available) {
            const date = formatFreezeDate(body.next_available, locale);
            toast.error(
              t
                ? t("streakTracker.freezeCooldownError", { date })
                : `Streak freezes are limited to one every 7 days. Next one available on ${date}.`
            );
            // Use the server's answer directly rather than a cached re-fetch.
            setFreeze({
              hasFreeze: false,
              freezeDate: null,
              nextAvailable: body.next_available,
            });
            return;
          }
        }
        throw new Error("Failed to apply freeze");
      }

      const body = (await res.json().catch(() => null)) as {
        freeze?: { freeze_date?: string };
      } | null;
      await refreshAfterFreezeMutation(freezeUrl, {
        hasFreeze: true,
        freezeDate: body?.freeze?.freeze_date ?? null,
        nextAvailable: null,
      });
      toast.success(say("freezeOn"));
    } catch (err) {
      console.error("Failed to apply streak freeze:", err);
      toast.error(say("freezeFailed"));
      fetchFreeze();
    } finally {
      setFreezeLoading(false);
    }
  }

  async function handleCancelFreeze() {
    if (!confirmCancel) {
      setConfirmCancel(true);
      return;
    }

    setCancelling(true);
    try {
      const freezeUrl = buildFreezeUrl();
      const res = await fetch(freezeUrl, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to cancel freeze");

      setConfirmCancel(false);
      await refreshAfterFreezeMutation(freezeUrl, {
        hasFreeze: false,
        freezeDate: null,
        nextAvailable: null,
      });
    } catch (err) {
      console.error("Failed to cancel streak freeze:", err);
      toast.error(say("freezeCancelFailed"));
      fetchFreeze();
    } finally {
      setCancelling(false);
    }
  }

  const currentMilestone = [...STREAK_MILESTONES]
    .reverse()
    .find(
      (m) => data?.current && data.current >= m && m > lastCelebratedMilestone
    );
  const shouldShowBanner =
    data?.complete !== false &&
    currentMilestone &&
    !dismissedMilestones.includes(currentMilestone);

  const handleDismissBanner = () => {
    if (!currentMilestone) return;

    const updated = [...dismissedMilestones, currentMilestone];

    setDismissedMilestones(updated);

    setLastCelebratedMilestone(currentMilestone);

    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(
        "devtrack:last-celebrated-milestone",
        String(currentMilestone)
      );

      window.localStorage.setItem(
        "devtrack:dismissed-milestones",
        JSON.stringify(updated)
      );
    }
  };

  const handleCopy = async () => {
    if (!data) return;

    const textToCopy = [
      say("copyTitle"),
      say("copyCurrent", { days: data.current }),
      say("copyLongest", { days: data.longest }),
      say("copyActive", { days: data.totalActiveDays }),
    ].join("\n");

    if (await copy(textToCopy)) {
      toast.success(say("copied"));
    } else {
      toast.error(say("copyFailed"));
    }
  };

  return {
    selectedAccount,
    data,
    setData,
    contributionData,
    setContributionData,
    freezeDates,
    setFreezeDates,
    loading,
    setLoading,
    dismissedMilestones,
    setDismissedMilestones,
    lastCelebratedMilestone,
    setLastCelebratedMilestone,
    lastUpdated,
    minutesAgo,
    copied,
    error: error ? say("loadFailed") : null,
    setError,
    calendarMonth,
    setCalendarMonth,
    freeze,
    setFreeze,
    freezeLoading,
    setFreezeLoading,
    cancelling,
    setCancelling,
    confirmCancel,
    setConfirmCancel,
    showFreezeConfirm,
    setShowFreezeConfirm,
    isDownloading,
    setIsDownloading,
    containerRef,
    animatedCurrent,
    animatedLongest,
    animatedActiveDays,
    handleDownload,
    fetchStreak,
    fetchFreeze,
    handleApplyFreeze,
    handleCancelFreeze,
    currentMilestone,
    shouldShowBanner,
    handleDismissBanner,
    handleCopy,
  };
}
