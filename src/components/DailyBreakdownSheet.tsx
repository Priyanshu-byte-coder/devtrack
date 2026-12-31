"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

const EMPTY_REPO_LANGUAGES: Record<string, string[]> = {};

interface DailyBreakdownSheetProps {
  date: string | null;
  timezone?: string;
  accountId?: string | null;
  onClose: () => void;
  heatmapData?: Record<string, number>;
  selectedRepo?: string;
  selectedLanguage?: string;
  repoLanguages?: Record<string, string[]>;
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
  repoLanguages = EMPTY_REPO_LANGUAGES,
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
    return rawCommits.filter((item) => {
      if (selectedRepo !== "all" && item.repo !== selectedRepo) {
        return false;
      }
      if (selectedLanguage !== "all") {
        const repoLangs = repoLanguages[item.repo.toLowerCase()] ?? [];
        if (!repoLangs.includes(selectedLanguage)) {
          return false;
        }
      }
      return true;
    });
  }, [rawCommits, selectedRepo, selectedLanguage, repoLanguages]);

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
        className="fixed inset-0 z-40 bg-black/75"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("ariaLabel", { date: formattedDate })}
        className="dash-sheet"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h2 className="nd-h3">{t("title")}</h2>
            <p className="mt-2">{formattedDate}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closePanel")}
            className="dash-close"
          >
            <X aria-hidden="true" />
          </button>
        </div>
        {loading ? (
          <div className="dash-wait h-40" />
        ) : commits.length === 0 ? (
          <p className="text-lg">{t("empty")}</p>
        ) : (
          <ul className="dash-lines">
            {commits.map((item) => (
              <li key={item.repo}>
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  <b>
                    {item.count === 1
                      ? t("commitCount", { count: item.count })
                      : t("commitsCount", { count: item.count })}
                  </b>
                  <span>{item.repo}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
