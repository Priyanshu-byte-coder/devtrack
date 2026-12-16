"use client";

import Link from "@/components/Link";
import { useEffect, useState } from "react";
import { useAccount } from "@/components/AccountContext";
import { AlertTriangle, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

interface StreakAtRiskBannerProps {
  lastCommitDate?: string | null;
  currentStreak?: number;
  hasStreakFreeze?: boolean;
}

const DISMISSAL_KEY = "streak-banner-dismissed-date";

function getBrowserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function getTodayDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export default function StreakAtRiskBanner({
  lastCommitDate: propsLastCommitDate,
  currentStreak: propsCurrentStreak,
  hasStreakFreeze,
}: StreakAtRiskBannerProps) {
  const { selectedAccount } = useAccount();
  const t = useTranslations("activity");
  const locale = useLocale();
  const numberFormat = new Intl.NumberFormat(locale);

  const [dismissed, setDismissed] = useState(false);
  const [dismissalChecked, setDismissalChecked] = useState(false);
  const [lastCommitDate, setLastCommitDate] = useState(propsLastCommitDate);
  const [currentStreak, setCurrentStreak] = useState(propsCurrentStreak);
  const [hasStreakFreezeState, setHasStreakFreezeState] =
    useState(hasStreakFreeze);
  const [isAtRisk, setIsAtRisk] = useState(false);

  // Check whether the banner was dismissed today.
  useEffect(() => {
    try {
      const dismissedDate = window.localStorage.getItem(DISMISSAL_KEY);
      setDismissed(dismissedDate === getTodayDate());
    } catch {
      setDismissed(false);
    } finally {
      setDismissalChecked(true);
    }
  }, []);

  // Fetch streak data when props aren't provided.
  useEffect(() => {
    if (propsLastCommitDate === undefined || propsCurrentStreak === undefined) {
      const params = new URLSearchParams({
        timezone: getBrowserTimeZone(),
      });
      if (selectedAccount !== null) {
        params.set("accountId", selectedAccount);
      }

      fetch(`/api/metrics/streak?${params.toString()}`)
        .then((r) => {
          if (!r.ok) throw new Error("Failed to fetch streak");
          return r.json();
        })
        .then((data) => {
          setLastCommitDate(data.lastCommitDate ?? null);
          setCurrentStreak(data.current);
        })
        .catch(() => {});
    } else {
      setLastCommitDate(propsLastCommitDate);
      setCurrentStreak(propsCurrentStreak);
    }
  }, [propsLastCommitDate, propsCurrentStreak, selectedAccount]);

  // Check streak freeze status.
  useEffect(() => {
    if (hasStreakFreeze === undefined) {
      const params = new URLSearchParams({
        timezone: getBrowserTimeZone(),
      });
      fetch(`/api/streak/freeze?${params.toString()}`)
        .then((r) => {
          if (!r.ok) throw new Error("Failed to fetch streak freeze");
          return r.json();
        })
        .then((data) => {
          setHasStreakFreezeState(data.hasFreeze);
        })
        .catch(() => {});
    } else {
      setHasStreakFreezeState(hasStreakFreeze);
    }
  }, [hasStreakFreeze]);

  // Determine whether the streak is at risk.
  useEffect(() => {
    if (
      dismissed ||
      hasStreakFreezeState ||
      currentStreak === undefined ||
      currentStreak <= 0 ||
      !lastCommitDate
    ) {
      setIsAtRisk(false);
      return;
    }

    const now = new Date();

    // Only show the banner after 8 PM.
    if (now.getHours() < 20) {
      setIsAtRisk(false);
      return;
    }

    // Check whether the last commit was today.
    if (lastCommitDate === getTodayDate()) {
      setIsAtRisk(false);
      return;
    }

    setIsAtRisk(true);
  }, [lastCommitDate, currentStreak, hasStreakFreezeState, dismissed]);

  const handleDismiss = () => {
    try {
      window.localStorage.setItem(DISMISSAL_KEY, getTodayDate());
    } catch {
      // Keep the banner dismissible when browser storage is unavailable.
    }

    setDismissed(true);
  };

  if (!dismissalChecked) return null;

  // Hide while loading freeze status or when the streak is not at risk.
  if (!isAtRisk || dismissed || hasStreakFreezeState !== false) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-2 border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_12%,var(--card))] p-4 text-[var(--warning)] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4"
    >
      <div className="flex items-start sm:items-center gap-3">
        <AlertTriangle
          size={20}
          className="flex-shrink-0 mt-0.5 sm:mt-0"
          aria-hidden="true"
        />
        <div>
          <p className="font-semibold">{t("streakAtRisk.title")}</p>
          <p className="text-sm opacity-90">
            {t("streakAtRisk.description", {
              streak: numberFormat.format(currentStreak ?? 0),
            })}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3 self-end sm:self-auto">
        <Link
          href="/dashboard/activity#streaks"
          className="inline-flex items-center justify-center border-2 border-[var(--warning)] bg-warning/20 px-3.5 py-1.5 text-xs font-semibold hover:bg-warning/30 transition-colors active:translate-y-0.5"
        >
          {t("streakAtRisk.viewStreak")}
        </Link>

        <button
          onClick={handleDismiss}
          className="border border-warning/40 p-1.5 opacity-80 hover:bg-warning/20 hover:opacity-100 transition-colors active:translate-y-0.5"
          aria-label={t("streakAtRisk.dismiss")}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
