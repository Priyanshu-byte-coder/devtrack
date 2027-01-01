"use client";

import Link from "@/components/Link";
import { useEffect, useState } from "react";
import { useAccount } from "@/components/AccountContext";
import { X } from "lucide-react";
import Notice from "@/components/dashboard/Notice";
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
    <Notice
      role="status"
      tone="var(--c-orange)"
      title={t("streakAtRisk.title")}
      actions={
        <>
          <Link href="/dashboard/activity#streaks" className="nd-btn">
            {t("streakAtRisk.viewStreak")}
          </Link>
          <button
            type="button"
            onClick={handleDismiss}
            className="dash-close"
            aria-label={t("streakAtRisk.dismiss")}
          >
            <X aria-hidden="true" />
          </button>
        </>
      }
    >
      <p>
        {t("streakAtRisk.description", {
          streak: numberFormat.format(currentStreak ?? 0),
        })}
      </p>
    </Notice>
  );
}
