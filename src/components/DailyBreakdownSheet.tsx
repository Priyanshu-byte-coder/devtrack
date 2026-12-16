"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

interface DailyBreakdownSheetProps {
  date: string | null;
  timezone?: string;
  accountId?: string | null;
  onClose: () => void;
  heatmapData?: Record<string, number>;
  selectedRepo?: string;
  selectedLanguage?: string;
  reposData?: any[];
}

interface RepoCommit {
  repo: string;
  count: number;
  url: string;
}

export default function DailyBreakdownSheet({
  date,
  timezone = "UTC",
  accountId,
  onClose,
  heatmapData,
  selectedRepo = "all",
  selectedLanguage = "all",
  reposData = [],
}: DailyBreakdownSheetProps) {
  const t = useTranslations("activity.dailyBreakdown");
  const locale = useLocale();

  const [rawCommits, setRawCommits] = useState<RepoCommit[]>([]);
  const [loading, setLoading] = useState(false);
  const isOpen = date !== null;

  useEffect(() => {
    if (!date) return;
    const totalForDay = heatmapData?.[date] ?? 0;
    if (totalForDay === 0) {
      setRawCommits([]);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({ date, timezone });
    if (accountId) params.set("accountId", accountId);

    fetch(`/api/metrics/contributions/daily?${params.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error("Failed to fetch daily contributions");
        return res.json();
      })
      .then((result) => {
        if (active) setRawCommits(result.repos ?? []);
      })
      .catch(() => {
        if (active) setRawCommits([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [date, heatmapData, accountId, timezone]);

  const commits = useMemo(() => {
    const repoLangsMap = new Map<string, string[]>();
    reposData.forEach((repo) => {
      const langs = repo.languages?.map((l: any) => l.name) ?? [];
      repoLangsMap.set(repo.name, langs);
    });

    return rawCommits.filter((item) => {
      if (selectedRepo !== "all" && item.repo !== selectedRepo) {
        return false;
      }
      if (selectedLanguage !== "all") {
        const repoLangs = repoLangsMap.get(item.repo) ?? [];
        if (!repoLangs.includes(selectedLanguage)) {
          return false;
        }
      }
      return true;
    });
  }, [rawCommits, selectedRepo, selectedLanguage, reposData]);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (sheetRef.current && !sheetRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [isOpen, onClose]);
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  if (!isOpen) return null;

  const formattedDate = date
    ? new Date(date + "T00:00:00").toLocaleDateString(locale, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : "";

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("ariaLabel", { date: formattedDate })}
        className="fixed right-0 top-0 z-50 flex h-full w-80 flex-col border-l border-[var(--border)] bg-[var(--card)] shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] p-4">
          <div>
            <h2 className="font-semibold text-[var(--card-foreground)]">
              {t("title")}
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              {formattedDate}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closePanel")}
            className="rounded p-1 text-[var(--muted-foreground)] hover:text-[var(--card-foreground)]"
          >
            ✕
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-14 animate-pulse rounded-lg bg-[var(--card-muted)]"
                />
              ))}
            </div>
          ) : commits.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <p className="text-sm text-[var(--muted-foreground)]">
                {t("empty")}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {commits.map((item) => (
                <a
                  key={item.repo}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between rounded-lg border border-[var(--border)] p-3 hover:bg-accent/10"
                >
                  <span className="truncate text-sm font-medium text-[var(--card-foreground)]">
                    {item.repo}
                  </span>
                  <span className="ml-2 shrink-0 rounded-full bg-accent/20 px-2 py-0.5 text-xs font-semibold text-[var(--accent-foreground)]">
                    {item.count === 1
                      ? t("commitCount", { count: item.count })
                      : t("commitsCount", { count: item.count })}
                  </span>
                </a>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
