"use client";

import { useCallback, useEffect, useRef, useState, memo, useMemo } from "react";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { serverMessage } from "@/i18n/server-message";
import {
  useUserSettings,
  updateCachedUserSettings,
} from "@/hooks/useUserSettings";
import { useMinutesAgo } from "@/hooks/useMinutesAgo";
import { useAccount } from "@/components/AccountContext";
import { BOOKMARKS_KEY, readUserItem } from "@/components/user-storage";
import type { RepoHealthScore } from "@/types/repo-health";
import RepoHealthPanel from "@/components/RepoHealthPanel";
import RepoActivityDrawer from "@/components/RepoActivityDrawer";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  ExternalLink,
  Pin,
  Search,
  X,
} from "lucide-react";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import {
  getCodebaseSizeFromLanguages,
  type CodebaseSize,
} from "@/lib/codebase-size";
import { languageColor } from "@/lib/language-colors";
import "@/components/dashboard/repos/repos.css";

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

    const healthTone = health
      ? ({ green: "var(--c-green)", yellow: "var(--c-gold)" }[
          health.grade as string
        ] ?? "var(--c-red)")
      : undefined;

    const visibleLanguages = repo.languages
      ? getVisibleLanguages(repo.languages, t("topRepos.otherLanguage"))
      : [];
    const codebaseSize = getCodebaseSizeFromLanguages(repo.languages);

    const sizeConfig: Record<
      CodebaseSize,
      { ariaLabel: string; label: string }
    > = {
      Small: {
        ariaLabel: t("topRepos.codebaseSizeSmallAria"),
        label: t("topRepos.codebaseSizeSmall"),
      },
      Medium: {
        ariaLabel: t("topRepos.codebaseSizeMediumAria"),
        label: t("topRepos.codebaseSizeMedium"),
      },
      Large: {
        ariaLabel: t("topRepos.codebaseSizeLargeAria"),
        label: t("topRepos.codebaseSizeLarge"),
      },
    };

    return (
      <li className="repo-row">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => onSelectActivity(repo.name)}
            className="repo-name dash-name"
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
            <span className="mr-2 text-[var(--muted-foreground)]">
              #{idx + 1}
            </span>
            {shortName}
          </button>
          {(isPinned || visibleLanguages.length > 0 || codebaseSize) && (
            <div className="dash-tags">
              {isPinned && <b data-warn="">{t("topRepos.pinnedBadge")}</b>}
              {visibleLanguages.map((language) => (
                <span
                  key={language.name}
                  className="inline-flex items-center gap-2"
                  title={`${language.name}: ${language.percentage}%`}
                >
                  <i
                    className="h-3.5 w-3.5"
                    style={{ background: languageColor(language.name) }}
                  />
                  <span className="text-[var(--foreground)]">
                    {language.name}
                  </span>
                  <span>{language.percentage}%</span>
                </span>
              ))}
              {codebaseSize && (
                <span
                  aria-label={sizeConfig[codebaseSize].ariaLabel}
                  title={sizeConfig[codebaseSize].ariaLabel}
                >
                  {sizeConfig[codebaseSize].label}
                </span>
              )}
            </div>
          )}
        </div>
        <p className="dash-count">
          {t("topRepos.commitsCount", {
            count: numberFormat.format(repo.commits),
          })}
        </p>
        <div className="dash-meter" aria-hidden="true">
          <span style={{ width: `${barWidth}%` }} />
        </div>
        <div className="nd-row">
          {healthLoading ? (
            <span className="dash-wait h-11 w-14" aria-hidden="true" />
          ) : health ? (
            <button
              type="button"
              onClick={() => onSelectHealth(repo.name)}
              className="repo-health"
              style={{ background: healthTone }}
              title={badgeTitle}
              aria-label={t("topRepos.viewHealthAria", { name: shortName })}
            >
              {health.score}
            </button>
          ) : (
            <span
              className="repo-health"
              title={t("topRepos.noHealthDataTitle")}
            >
              --
            </span>
          )}
          <a
            href={repo.url || `https://github.com/${repo.name}`}
            target="_blank"
            rel="noopener noreferrer"
            className="nd-line dash-tool"
            title={t("actions.openInGithub")}
            aria-label={t("topRepos.openRepoInGithub", { name: repo.name })}
          >
            <ExternalLink aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={() => onToggleBookmark(repo.name)}
            className="nd-line dash-tool"
            style={{ ["--line" as string]: "var(--c-purple)" }}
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
              aria-hidden="true"
              fill={isBookmarked ? "currentColor" : "none"}
            />
          </button>
          <button
            type="button"
            onClick={() => onTogglePin(repo.name)}
            className="nd-line dash-tool"
            style={{ ["--line" as string]: "var(--c-gold)" }}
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
            <Pin aria-hidden="true" fill={isPinned ? "currentColor" : "none"} />
          </button>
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
  const hq = useTranslations("hq.repos");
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
  const [bookmarkedRepos, setBookmarkedRepos] = useState<string[]>([]);
  const userId = useSession().data?.githubId;
  // A ref because memoized rows keep the first toggle handler they were given.
  const bookmarksKey = useRef<string | null>(null);

  useEffect(() => {
    bookmarksKey.current = userId ? `${BOOKMARKS_KEY}:${userId}` : null;
    if (!bookmarksKey.current) return;
    try {
      const stored = readUserItem(bookmarksKey.current, BOOKMARKS_KEY);
      setBookmarkedRepos(stored ? JSON.parse(stored) : []);
    } catch (err) {
      console.error("Failed to parse bookmarked repos", err);
    }
  }, [userId]);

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

  const handleToggleBookmark = useCallback((repoName: string) => {
    setBookmarkedRepos((prev) => {
      const next = prev.includes(repoName)
        ? prev.filter((name) => name !== repoName)
        : [...prev, repoName];
      if (bookmarksKey.current) {
        try {
          window.localStorage.setItem(
            bookmarksKey.current,
            JSON.stringify(next)
          );
        } catch {
          // Storage full or blocked: the bookmark lasts for this page view.
        }
      }
      return next;
    });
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
              ? serverMessage(locale, d.partialReason, hq("partialReason"))
              : null
          );
        }
      )
      .catch(() => setError(t("topRepos.failedToLoad")))
      .finally(() => {
        setLoading(false);
        setLastUpdated(new Date());
      });
  }, [days, selectedAccount, t, hq, locale, setSearchQuery]);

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

  const sortIcon = (column: "commits" | "name") => {
    const Icon =
      sortColumn !== column
        ? ArrowUpDown
        : sortDirection === "asc"
          ? ArrowUp
          : ArrowDown;
    return <Icon className="h-5 w-5" aria-hidden="true" />;
  };

  return (
    <Widget
      title={
        !loading && repos.length > 0
          ? t("topRepos.titleWithCount", {
              count: numberFormat.format(repos.length),
            })
          : t("topRepos.title")
      }
      tone="var(--c-cyan)"
      controls={
        <span className="nd-line nd-chip dash-select">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            aria-label={t("topRepos.timeRangeAria")}
          >
            <option value={7}>{t("actions.timeRanges.last7d")}</option>
            <option value={30}>{t("actions.timeRanges.last30d")}</option>
            <option value={90}>{t("actions.timeRanges.last90d")}</option>
          </select>
        </span>
      }
    >
      {partialReason && (
        <p role="status" className="nd-note mb-5">
          {t("topRepos.partialHistoryNotice", { reason: partialReason })}
        </p>
      )}
      {pinError && <p className="dash-alert">{pinError}</p>}

      <div
        className="dash-choice mb-6"
        role="group"
        aria-label={t("topRepos.filterTabsAria")}
      >
        <button
          type="button"
          onClick={() => setActiveTab("all")}
          aria-pressed={activeTab === "all"}
          className="nd-line nd-chip"
        >
          {t("actions.allRecommended")}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("saved")}
          aria-pressed={activeTab === "saved"}
          className="nd-line nd-chip"
        >
          <span>{t("actions.savedProjects")}</span>
          {bookmarkedRepos.length > 0 && <b>{bookmarkedRepos.length}</b>}
        </button>
      </div>

      {loading ? (
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{t("topRepos.loading")}</span>
          <div aria-hidden="true" className="dash-wait h-96" />
        </div>
      ) : error ? (
        <WidgetMessage
          error
          action={
            <button
              type="button"
              onClick={fetchRepos}
              className="nd-line nd-chip"
            >
              {t("actions.tryAgain")}
            </button>
          }
        >
          {error}
        </WidgetMessage>
      ) : repos.length === 0 ? (
        <WidgetMessage
          action={
            <a
              href="https://github.com/new"
              target="_blank"
              rel="noopener noreferrer"
              className="nd-btn nd-btn-alt"
              style={{ ["--line" as string]: "var(--c-cyan)" }}
            >
              {t("actions.createRepository")}
            </a>
          }
        >
          <h3 className="nd-h3">{t("topRepos.noReposFound")}</h3>
          <p className="mt-2">{t("topRepos.noReposFoundDesc")}</p>
        </WidgetMessage>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-4">
            <div className="nd-field dash-search">
              <Search aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("topRepos.searchPlaceholder")}
                aria-label={t("topRepos.searchAria")}
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={t("actions.clearSearch")}
                  className="dash-close"
                >
                  <X aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="dash-choice">
              <button
                type="button"
                onClick={() => handleSort("name")}
                className="nd-line nd-chip"
                aria-label={t("topRepos.sortByRepoName")}
              >
                {t("topRepos.tableHeaderRepo")} {sortIcon("name")}
              </button>
              <button
                type="button"
                onClick={() => handleSort("commits")}
                className="nd-line nd-chip"
                aria-label={t("topRepos.sortByCommitCount")}
              >
                {t("topRepos.tableHeaderCommits")} {sortIcon("commits")}
              </button>
            </div>
          </div>
          {filteredRepos.length === 0 ? (
            <p className="py-6 text-xl">{t("topRepos.noReposMatch")}</p>
          ) : (
            <ul className="dash-items">
              {filteredRepos.map((repo, idx) => (
                <RepoItem
                  key={repo.name}
                  repo={repo}
                  idx={idx}
                  isPinned={pinnedRepos.includes(repo.name)}
                  isBookmarked={bookmarkedRepos.includes(repo.name)}
                  barWidth={Math.max(
                    Math.round((repo.commits / maxCommits) * 100),
                    4
                  )}
                  shortName={repo.name.split("/")[1] ?? repo.name}
                  health={healthScores[repo.name]}
                  healthLoading={healthLoading}
                  onSelectActivity={setSelectedRepoForActivity}
                  onSelectHealth={setActiveHealthRepo}
                  onTogglePin={togglePin}
                  onToggleBookmark={handleToggleBookmark}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {updatedLabel && <p className="nd-note mt-4">{updatedLabel}</p>}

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
    </Widget>
  );
}
