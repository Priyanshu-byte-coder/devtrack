"use client";
import SectionHeader from "./SectionHeader";

import { useCallback, useEffect, useState, memo, useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  useUserSettings,
  updateCachedUserSettings,
} from "@/hooks/useUserSettings";
import { useMinutesAgo } from "@/hooks/useMinutesAgo";
import { useAccount } from "@/components/AccountContext";
import type { RepoHealthScore } from "@/types/repo-health";
import RepoHealthPanel from "@/components/RepoHealthPanel";
import RepoActivityDrawer from "@/components/RepoActivityDrawer";
import { Search, Bookmark } from "lucide-react";
import { SkeletonBlock } from "./WidgetSkeleton";
import {
  getCodebaseSizeFromLanguages,
  type CodebaseSize,
} from "@/lib/codebase-size";
import { arcadeTabClass, arcadeTabGroupClass } from "@/components/ui/arcade";
import { nativeSelectClass } from "@/components/ui/select";

interface RepoItemProps {
  repo: Repo;
  idx: number;
  isPinned: boolean;
  isBookmarked: boolean;
  barWidth: number;
  shortName: string;
  health: RepoHealthScore | undefined;
  healthLoading: boolean;
  onSelectActivity: (name: string) => void;
  onSelectHealth: (name: string) => void;
  onTogglePin: (name: string) => void;
  onToggleBookmark: (name: string) => void;
}

const RepoItem = memo(
  ({
    repo,
    idx,
    isPinned,
    isBookmarked,
    barWidth,
    shortName,
    health,
    healthLoading,
    onSelectActivity,
    onSelectHealth,
    onTogglePin,
    onToggleBookmark,
  }: RepoItemProps) => {
    const t = useTranslations("repositories");
    const locale = useLocale();
    const numberFormat = new Intl.NumberFormat(locale);
    const badgeTitle = health
      ? t(
          health.signals.avgPrOpenTimeHours === null
            ? "topRepos.healthBadgeTitleNoTime"
            : "topRepos.healthBadgeTitle",
          {
            commitFrequency: numberFormat.format(
              health.signals.commitFrequency
            ),
            prMergeRate:
              health.signals.prMergeRate === null
                ? "—"
                : `${numberFormat.format(Math.round(health.signals.prMergeRate * 100))}%`,
            avgPrTime:
              health.signals.avgPrOpenTimeHours === null
                ? "—"
                : numberFormat.format(
                    Math.round(health.signals.avgPrOpenTimeHours)
                  ),
            openIssues: numberFormat.format(health.signals.openIssuesCount),
            daysSinceLastCommit: numberFormat.format(
              health.signals.daysSinceLastCommit
            ),
          }
        )
      : undefined;

    const badgeClass =
      health?.grade === "green"
        ? "bg-success/15 text-[var(--success)] border border-success/25"
        : health?.grade === "yellow"
          ? "bg-warning/15 text-[var(--warning)] border border-warning/25"
          : "bg-destructive/15 text-[var(--destructive)] border border-destructive/25";

    const visibleLanguages = repo.languages
      ? getVisibleLanguages(repo.languages, t("topRepos.otherLanguage"))
      : [];
    const codebaseSize = getCodebaseSizeFromLanguages(repo.languages);

    const sizeConfig: Record<
      CodebaseSize,
      { classes: string; ariaLabel: string; label: string }
    > = {
      Small: {
        classes:
          "bg-success/10 text-foreground dark:text-success border-success/20",
        ariaLabel: t("topRepos.codebaseSizeSmallAria"),
        label: t("topRepos.codebaseSizeSmall"),
      },
      Medium: {
        classes:
          "bg-warning/10 text-foreground dark:text-warning border-warning/20",
        ariaLabel: t("topRepos.codebaseSizeMediumAria"),
        label: t("topRepos.codebaseSizeMedium"),
      },
      Large: {
        classes:
          "bg-accent/10 text-foreground dark:text-accent border-accent/20",
        ariaLabel: t("topRepos.codebaseSizeLargeAria"),
        label: t("topRepos.codebaseSizeLarge"),
      },
    };

    return (
      <li>
        <div className="flex items-center justify-between text-sm mb-1">
          <div className="flex items-center gap-2 max-w-[60%] sm:max-w-[70%]">
            <button
              type="button"
              onClick={() => onSelectActivity(repo.name)}
              className="truncate text-[var(--card-foreground)] transition-colors hover:text-[var(--accent)] text-left font-medium"
              title={[
                repo.name,
                repo.description ?? t("topRepos.noDescription"),
                repo.languages?.[0]
                  ? t("topRepos.languageTooltip", {
                      language: repo.languages[0].name,
                    })
                  : null,
              ]
                .filter(Boolean)
                .join("\n")}
            >
              <span className="mr-1 text-[var(--muted-foreground)] font-normal">
                #{idx + 1}
              </span>
              {shortName}
              {isPinned && (
                <span className="ml-2 inline-flex items-center rounded-md bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--accent)_20%,transparent)] align-middle">
                  {t("topRepos.pinnedBadge")}
                </span>
              )}
            </button>
            <a
              href={repo.url || `https://github.com/${repo.name}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors shrink-0"
              title={t("actions.openInGithub")}
              aria-label={t("topRepos.openRepoInGithub", { name: repo.name })}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M15 3h6v6" />
                <path d="M10 14 21 3" />
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              </svg>
            </a>
          </div>
          <span className="shrink-0 flex items-center gap-2">
            {healthLoading ? (
              <SkeletonBlock className="h-5 w-9" />
            ) : health ? (
              <button
                type="button"
                onClick={() => onSelectHealth(repo.name)}
                className={`inline-flex cursor-pointer items-center px-2 py-0.5 text-xs font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${badgeClass}`}
                title={badgeTitle}
                aria-label={t("topRepos.viewHealthAria", { name: shortName })}
              >
                {health.score}
              </button>
            ) : (
              <span
                className="inline-flex items-center border border-[var(--border)] bg-[var(--control)] px-2 py-0.5 text-xs font-semibold text-[var(--muted-foreground)]"
                title={t("topRepos.noHealthDataTitle")}
              >
                --
              </span>
            )}
            <span className="text-[var(--muted-foreground)]">
              {t("topRepos.commitsCount", {
                count: numberFormat.format(repo.commits),
              })}
            </span>
            <button
              type="button"
              onClick={() => onToggleBookmark(repo.name)}
              className="ml-1 p-1 hover:bg-[var(--card-muted)] rounded-md transition-colors"
              title={
                isBookmarked
                  ? t("topRepos.bookmarkRemoveAria", { name: shortName })
                  : t("topRepos.bookmarkAddAria", { name: shortName })
              }
              aria-label={
                isBookmarked
                  ? t("topRepos.bookmarkRemoveAria", { name: repo.name })
                  : t("topRepos.bookmarkAddAria", { name: repo.name })
              }
            >
              <Bookmark
                className={`w-3.5 h-3.5 transition-colors ${isBookmarked ? "text-[var(--accent)] fill-[var(--accent)]" : "text-[var(--muted-foreground)]"}`}
              />
            </button>
            <button
              type="button"
              onClick={() => onTogglePin(repo.name)}
              className="p-1 hover:bg-[var(--card-muted)] rounded-md transition-colors"
              title={
                isPinned
                  ? t("topRepos.pinRemoveTitle", { name: shortName })
                  : t("topRepos.pinAddTitle", { name: shortName })
              }
              aria-label={
                isPinned
                  ? t("topRepos.pinRemoveAria", { name: repo.name })
                  : t("topRepos.pinAddAria", { name: repo.name })
              }
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill={isPinned ? "currentColor" : "none"}
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={
                  isPinned
                    ? "text-[var(--accent)]"
                    : "text-[var(--muted-foreground)]"
                }
              >
                <path d="M12 17v5" />
                <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
              </svg>
            </button>
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--control)]">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-500"
            style={{ width: `${barWidth}%` }}
          />
        </div>
        <div className="mt-2 min-h-6">
          {(visibleLanguages.length > 0 || codebaseSize) && (
            <div className="flex flex-wrap gap-1.5 text-[11px] text-[var(--muted-foreground)]">
              {visibleLanguages.map((language) => (
                <span
                  key={language.name}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--control)] px-2 py-0.5"
                  title={`${language.name}: ${language.percentage}%`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: getLanguageColor(language.name) }}
                  />
                  <span className="text-[var(--card-foreground)]">
                    {language.name}
                  </span>
                  <span>{language.percentage}%</span>
                </span>
              ))}
              {codebaseSize && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium ${sizeConfig[codebaseSize].classes}`}
                  aria-label={sizeConfig[codebaseSize].ariaLabel}
                  title={sizeConfig[codebaseSize].ariaLabel}
                >
                  {sizeConfig[codebaseSize].label}
                </span>
              )}
            </div>
          )}
        </div>
      </li>
    );
  },
  (prevProps, nextProps) => {
    return (
      prevProps.repo.name === nextProps.repo.name &&
      prevProps.repo.commits === nextProps.repo.commits &&
      prevProps.idx === nextProps.idx &&
      prevProps.isPinned === nextProps.isPinned &&
      prevProps.isBookmarked === nextProps.isBookmarked &&
      prevProps.barWidth === nextProps.barWidth &&
      prevProps.shortName === nextProps.shortName &&
      prevProps.healthLoading === nextProps.healthLoading &&
      prevProps.health?.score === nextProps.health?.score &&
      prevProps.health?.grade === nextProps.health?.grade
    );
  }
);
RepoItem.displayName = "RepoItem";

interface RepoLanguage {
  name: string;
  bytes: number;
  percentage: number;
}

interface Repo {
  name: string;
  commits: number;
  url: string;
  description: string | null;
  languages?: RepoLanguage[];
}

const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: "#3178c6",
  JavaScript: "#f7df1e",
  Python: "#3572A5",
  Go: "#00ADD8",
  Rust: "#dea584",
  Java: "#b07219",
  CSS: "#563d7c",
  HTML: "#e34c26",
  Ruby: "#701516",
  Shell: "#89e051",
};

const FALLBACK_LANGUAGE_COLOR = "var(--muted-foreground)";

function getLanguageColor(name: string): string {
  return LANGUAGE_COLORS[name] ?? FALLBACK_LANGUAGE_COLOR;
}

function getVisibleLanguages(
  languages: RepoLanguage[],
  otherLabel = "Other"
): RepoLanguage[] {
  const sorted = [...languages].sort((a, b) => b.percentage - a.percentage);

  if (sorted.length <= 3) {
    const total = sorted.reduce((sum, lang) => sum + lang.percentage, 0);
    const otherPercentage = Math.round((100 - total) * 10) / 10;

    if (total < 100 && sorted.length > 0 && otherPercentage > 0) {
      return [
        ...sorted,
        {
          name: otherLabel,
          bytes: 0,
          percentage: otherPercentage,
        },
      ];
    }
    return sorted;
  }

  const topLanguages = sorted.slice(0, 2);
  const otherPercentage =
    Math.round(
      sorted.slice(2).reduce((sum, lang) => sum + lang.percentage, 0) * 10
    ) / 10;

  return [
    ...topLanguages,
    {
      name: otherLabel,
      bytes: 0,
      percentage: otherPercentage,
    },
  ];
}

export default function TopRepos() {
  const t = useTranslations("repositories");
  const locale = useLocale();
  const numberFormat = new Intl.NumberFormat(locale);
  const { selectedAccount } = useAccount();
  const [partialReason, setPartialReason] = useState<string | null>(null);
  const [repos, setRepos] = useState<Repo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState(30);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const updatedLabel = useMinutesAgo(lastUpdated);
  const [healthScores, setHealthScores] = useState<
    Record<string, RepoHealthScore>
  >({});
  const [healthLoading, setHealthLoading] = useState(true);
  const [sortColumn, setSortColumn] = useState<"commits" | "name">("commits");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [pinnedRepos, setPinnedRepos] = useState<string[]>([]);
  const [pinError, setPinError] = useState<string | null>(null);
  const [activeHealthRepo, setActiveHealthRepo] = useState<string | null>(null);
  const [selectedRepoForActivity, setSelectedRepoForActivity] = useState<
    string | null
  >(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"all" | "saved">("all");

  // --- PERSISTENCE LOGIC ---
  const [bookmarkedRepos, setBookmarkedRepos] = useState<string[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = window.localStorage.getItem("devtrack_bookmarked_repos");
        return stored ? JSON.parse(stored) : [];
      } catch (err) {
        console.error("Failed to parse bookmarked repos", err);
        return [];
      }
    }
    return [];
  });

  const { data: userSettings } = useUserSettings();

  useEffect(() => {
    if (userSettings?.pinned_repos) {
      setPinnedRepos(userSettings.pinned_repos);
    }
  }, [userSettings?.pinned_repos]);

  useEffect(() => {
    const savedDays = localStorage.getItem("devtrack_dashboard_range");
    if (savedDays) {
      setDays(Number(savedDays));
    }
  }, []);

  useEffect(() => {
    localStorage.setItem("devtrack_dashboard_range", String(days));
  }, [days]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        "devtrack_bookmarked_repos",
        JSON.stringify(bookmarkedRepos)
      );
    }
  }, [bookmarkedRepos]);

  const handleToggleBookmark = useCallback((repoName: string) => {
    setBookmarkedRepos((prev) =>
      prev.includes(repoName)
        ? prev.filter((name) => name !== repoName)
        : [...prev, repoName]
    );
  }, []);

  const togglePin = useCallback(
    (repoFullName: string) => {
      setPinError(null);

      setPinnedRepos((prevPins) => {
        const isPinned = prevPins.includes(repoFullName);
        let newPinsArray: string[];

        if (isPinned) {
          newPinsArray = prevPins.filter((name) => name !== repoFullName);
        } else {
          if (prevPins.length >= 3) {
            setPinError(t("topRepos.maxPinsError"));
            return prevPins;
          }
          newPinsArray = [...prevPins, repoFullName];
        }

        fetch("/api/user/settings", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ pinned_repos: newPinsArray }),
        })
          .then((res) => {
            if (!res.ok) throw new Error("Failed to update pins");
            updateCachedUserSettings((prev) =>
              prev ? { ...prev, pinned_repos: newPinsArray } : prev
            );
          })
          .catch((err) => {
            console.error(err);
            setPinnedRepos(prevPins);
          });

        return newPinsArray;
      });
    },
    [t]
  );

  const fetchRepos = useCallback(() => {
    setLoading(true);
    setError(null);
    setSearchQuery("");
    const accountParam =
      selectedAccount !== null
        ? `&accountId=${encodeURIComponent(selectedAccount)}`
        : "";
    fetch(`/api/metrics/repos?days=${days}${accountParam}`)
      .then((r) => {
        if (!r.ok) throw new Error("Failed to load top repositories");
        return r.json();
      })
      .then(
        (d: { repos: Repo[]; complete?: boolean; partialReason?: string }) => {
          setRepos(d.repos ?? []);
          setPartialReason(
            d.complete === false
              ? (d.partialReason ?? "Incomplete commit history")
              : null
          );
        }
      )
      .catch(() => setError(t("topRepos.failedToLoad")))
      .finally(() => {
        setLoading(false);
        setLastUpdated(new Date());
      });
  }, [days, selectedAccount, t, setSearchQuery]);

  const fetchHealthScores = useCallback(() => {
    setHealthLoading(true);
    const accountParam =
      selectedAccount !== null
        ? `?accountId=${encodeURIComponent(selectedAccount)}`
        : "";
    fetch(
      `/api/metrics/repo-health${accountParam}${accountParam ? "&" : "?"}days=${days}`
    )
      .then((r) => {
        if (!r.ok) throw new Error("Failed to load repo health");
        return r.json();
      })
      .then((d: { repos: RepoHealthScore[] }) => {
        const map: Record<string, RepoHealthScore> = {};
        for (const item of d.repos ?? []) {
          map[item.repo] = item;
        }
        setHealthScores(map);
      })
      .catch(() => setHealthScores({}))
      .finally(() => setHealthLoading(false));
  }, [days, selectedAccount]);

  useEffect(() => {
    fetchRepos();
    fetchHealthScores();
  }, [fetchRepos, fetchHealthScores, selectedAccount]);

  const handleSort = (column: "commits" | "name") => {
    if (sortColumn === column) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortColumn(column);
      setSortDirection("desc");
    }
  };

  const { filteredRepos, maxCommits } = useMemo(() => {
    const baseSorted = [...repos].sort((a, b) => {
      if (sortColumn === "name") {
        const nameA = (a.name.split("/")[1] ?? a.name).toLowerCase();
        const nameB = (b.name.split("/")[1] ?? b.name).toLowerCase();
        return sortDirection === "asc"
          ? nameA.localeCompare(nameB)
          : nameB.localeCompare(nameA);
      }
      return sortDirection === "asc"
        ? a.commits - b.commits
        : b.commits - a.commits;
    });

    const sorted = [
      ...(pinnedRepos
        .map((pin) => repos.find((r) => r.name === pin))
        .filter(Boolean) as Repo[]),
      ...baseSorted.filter((r) => !pinnedRepos.includes(r.name)),
    ];

    const tabFiltered =
      activeTab === "saved"
        ? sorted.filter((r) => bookmarkedRepos.includes(r.name))
        : sorted;

    const filtered = searchQuery.trim()
      ? tabFiltered.filter((r) =>
          r.name.toLowerCase().includes(searchQuery.toLowerCase())
        )
      : tabFiltered;

    const max = repos.reduce((m, r) => Math.max(m, r.commits), 1);

    return { filteredRepos: filtered, maxCommits: max };
  }, [
    repos,
    sortColumn,
    sortDirection,
    pinnedRepos,
    searchQuery,
    activeTab,
    bookmarkedRepos,
  ]);

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      {partialReason && (
        <p
          role="status"
          className="mb-3 text-xs text-[var(--muted-foreground)]"
        >
          {t("topRepos.partialHistoryNotice", { reason: partialReason })}
        </p>
      )}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <SectionHeader
            title={
              !loading && repos.length > 0
                ? t("topRepos.titleWithCount", {
                    count: numberFormat.format(repos.length),
                  })
                : t("topRepos.title")
            }
          />

          {pinError && (
            <p className="text-xs text-[var(--destructive)]">{pinError}</p>
          )}
        </div>
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          aria-label={t("topRepos.timeRangeAria")}
          className={`${nativeSelectClass} px-2 py-1 text-sm`}
        >
          <option value={7}>{t("actions.timeRanges.last7d")}</option>
          <option value={30}>{t("actions.timeRanges.last30d")}</option>
          <option value={90}>{t("actions.timeRanges.last90d")}</option>
        </select>
      </div>

      <div
        className={`${arcadeTabGroupClass} mb-4`}
        role="group"
        aria-label={t("topRepos.filterTabsAria")}
      >
        <button
          type="button"
          onClick={() => setActiveTab("all")}
          aria-pressed={activeTab === "all"}
          className={arcadeTabClass(activeTab === "all")}
        >
          {t("actions.allRecommended")}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("saved")}
          aria-pressed={activeTab === "saved"}
          className={arcadeTabClass(activeTab === "saved")}
        >
          <span>{t("actions.savedProjects")}</span>
          {bookmarkedRepos.length > 0 && (
            <span className="bg-[var(--accent)] px-1.5 py-0.5 text-[10px] text-accent-foreground dark:text-background">
              {bookmarkedRepos.length}
            </span>
          )}
        </button>
      </div>

      {loading ? (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="space-y-5 mt-4"
        >
          <span className="sr-only">{t("topRepos.loading")}</span>
          <div aria-hidden="true" className="space-y-5">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i}>
                <div className="flex items-center justify-between mb-2">
                  <SkeletonBlock className="h-4 w-1/3" />
                  <SkeletonBlock className="h-4 w-16" />
                </div>
                <SkeletonBlock className="h-1.5 w-full" />
              </div>
            ))}
          </div>
        </div>
      ) : error ? (
        <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-4 text-sm text-[var(--destructive)]">
          <p>{error}</p>
          <button
            type="button"
            onClick={fetchRepos}
            className="mt-3 rounded-md border border-destructive/30 px-3 py-1.5 text-xs font-medium text-[var(--destructive)] transition-colors hover:bg-destructive/10"
          >
            {t("actions.tryAgain")}
          </button>
        </div>
      ) : repos.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <div className="mb-3 text-4xl">📦</div>

          <h3 className="text-sm font-semibold text-[var(--card-foreground)]">
            {t("topRepos.noReposFound")}
          </h3>

          <p className="mt-2 max-w-sm text-sm text-[var(--muted-foreground)]">
            {t("topRepos.noReposFoundDesc")}
          </p>

          <a
            href="https://github.com/new"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex rounded-md border border-[var(--border)] px-4 py-2 text-sm font-medium hover:bg-[var(--control)]"
          >
            {t("actions.createRepository")}
          </a>
        </div>
      ) : (
        <>
          <div className="relative mb-4">
            <Search
              className="absolute left-3 top-2.5 h-4 w-4 text-[var(--muted-foreground)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("topRepos.searchPlaceholder")}
              aria-label={t("topRepos.searchAria")}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--control)] px-9 py-1.5 pr-10 text-sm text-[var(--card-foreground)] placeholder:text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus:border-[var(--accent)]"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] hover:text-[var(--card-foreground)]"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex items-center justify-between text-xs text-[var(--muted-foreground)] mb-2 px-0">
            <button
              type="button"
              onClick={() => handleSort("name")}
              className="flex items-center gap-1 hover:text-[var(--card-foreground)] transition-colors"
              aria-label={t("topRepos.sortByRepoName")}
            >
              {t("topRepos.tableHeaderRepo")}
              <span aria-hidden="true">
                {sortColumn === "name"
                  ? sortDirection === "asc"
                    ? "↑"
                    : "↓"
                  : "↕"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleSort("commits")}
              className="flex items-center gap-1 hover:text-[var(--card-foreground)] transition-colors"
              aria-label={t("topRepos.sortByCommitCount")}
            >
              {t("topRepos.tableHeaderCommits")}
              <span aria-hidden="true">
                {sortColumn === "commits"
                  ? sortDirection === "asc"
                    ? "↑"
                    : "↓"
                  : "↕"}
              </span>
            </button>
          </div>
          <ul className="space-y-3">
            {filteredRepos.length === 0 ? (
              <p className="text-sm text-[var(--muted-foreground)] py-4 text-center">
                {t("topRepos.noReposMatch")}
              </p>
            ) : (
              filteredRepos.map((repo, idx) => {
                const isPinned = pinnedRepos.includes(repo.name);

                const barWidth = Math.max(
                  Math.round((repo.commits / maxCommits) * 100),
                  4
                );

                const shortName = repo.name.split("/")[1] ?? repo.name;
                const health = healthScores[repo.name];

                return (
                  <RepoItem
                    key={repo.name}
                    repo={repo}
                    idx={idx}
                    isPinned={isPinned}
                    isBookmarked={bookmarkedRepos.includes(repo.name)}
                    barWidth={barWidth}
                    shortName={shortName}
                    health={health}
                    healthLoading={healthLoading}
                    onSelectActivity={setSelectedRepoForActivity}
                    onSelectHealth={setActiveHealthRepo}
                    onTogglePin={togglePin}
                    onToggleBookmark={handleToggleBookmark}
                  />
                );
              })
            )}
          </ul>
        </>
      )}

      {updatedLabel && (
        <p className="text-xs text-[var(--muted-foreground)] mt-2 text-right">
          {updatedLabel}
        </p>
      )}

      {activeHealthRepo && healthScores[activeHealthRepo] && (
        <RepoHealthPanel
          health={healthScores[activeHealthRepo]}
          days={days}
          isOpen={true}
          onClose={() => setActiveHealthRepo(null)}
        />
      )}

      <RepoActivityDrawer
        repoName={selectedRepoForActivity || ""}
        isOpen={!!selectedRepoForActivity}
        onClose={() => setSelectedRepoForActivity(null)}
      />
    </div>
  );
}
