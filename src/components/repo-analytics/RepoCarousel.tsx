"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import RepoCard from "./RepoCard";
import RepoAnalyticsSheet from "./RepoAnalyticsSheet";
import { ExplorerRepoCardData } from "@/lib/repo-analytics-types";
import { WidgetMessage } from "@/components/dashboard/Widget";

const PAGE_SIZE = 6;

export default function RepoCarousel({
  repos,
}: {
  repos: ExplorerRepoCardData[];
}) {
  const t = useTranslations("repositories.carousel");
  const [page, setPage] = useState(1);
  const [selectedRepo, setSelectedRepo] = useState<ExplorerRepoCardData | null>(
    null
  );
  const [query, setQuery] = useState("");
  const [languageFilter, setLanguageFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"activity" | "updated">("activity");

  const languages = useMemo(
    () =>
      Array.from(
        new Set(repos.map((r) => r.primaryLanguage).filter(Boolean) as string[])
      ).sort(),
    [repos]
  );

  const filteredRepos = useMemo(() => {
    const q = query.trim().toLowerCase();
    return repos
      .filter((repo) => !q || repo.fullName.toLowerCase().includes(q))
      .filter(
        (repo) =>
          languageFilter === "all" || repo.primaryLanguage === languageFilter
      )
      .sort((a, b) =>
        sortBy === "activity"
          ? b.commitCount - a.commitCount
          : new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
  }, [repos, query, languageFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredRepos.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRepos = filteredRepos.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  return (
    <>
      <div className="mb-10 flex flex-wrap items-center gap-4">
        <label className="nd-field dash-search">
          <span className="sr-only">{t("searchLabel")}</span>
          <Search aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={t("searchPlaceholder")}
          />
        </label>
        <label className="nd-line nd-chip dash-select">
          <span className="sr-only">{t("languageLabel")}</span>
          <select
            value={languageFilter}
            onChange={(e) => {
              setLanguageFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">{t("allLanguages")}</option>
            {languages.map((language) => (
              <option key={language} value={language}>
                {language}
              </option>
            ))}
          </select>
        </label>
        <div className="dash-choice" role="group" aria-label={t("sortAria")}>
          {(
            [
              ["activity", t("sortActive")],
              ["updated", t("sortRecent")],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setSortBy(value);
                setPage(1);
              }}
              aria-pressed={sortBy === value}
              className="nd-line nd-chip"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filteredRepos.length === 0 ? (
        <WidgetMessage>
          <h3 className="nd-h3">{t("emptyTitle")}</h3>
          <p className="mt-2">{t("emptyDescription")}</p>
        </WidgetMessage>
      ) : (
        <div className="repo-tiles">
          {pageRepos.map((repo) => (
            <RepoCard
              key={repo.id}
              repo={repo}
              onViewAnalytics={setSelectedRepo}
            />
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <nav
          className="mt-10 flex items-center justify-center gap-5"
          aria-label={t("paginationAria")}
        >
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={safePage === 1}
            aria-label={t("previousPage")}
            className="nd-line dash-tool"
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <span>
            {t("pageIndicator", { page: safePage, total: totalPages })}
          </span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={safePage === totalPages}
            aria-label={t("nextPage")}
            className="nd-line dash-tool"
          >
            <ChevronRight aria-hidden="true" />
          </button>
        </nav>
      )}

      <RepoAnalyticsSheet
        repoFullName={selectedRepo?.fullName ?? null}
        open={Boolean(selectedRepo)}
        onClose={() => setSelectedRepo(null)}
      />
    </>
  );
}
