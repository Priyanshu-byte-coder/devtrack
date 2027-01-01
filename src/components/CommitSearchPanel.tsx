"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { CommitItem } from "@/lib/github";

const PAGE_SIZE = 50;
const DEBOUNCE_MS = 300;

interface CommitSearchPanelProps {
  commits: CommitItem[];
  loading: boolean;
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;

  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  const matchRegex = new RegExp(`^${escaped}$`, "i");

  return (
    <>
      {parts.map((part, i) =>
        matchRegex.test(part) ? (
          <mark key={i} className="bg-[var(--c-gold)] text-[#05070f]">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export default function CommitSearchPanel({
  commits,
  loading,
}: CommitSearchPanelProps) {
  const t = useTranslations("repositories");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [isOpen, setIsOpen] = useState(false);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchQuery), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Reset visible count when query changes
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [debouncedQuery]);

  const filteredCommits = useMemo(() => {
    if (!debouncedQuery) return commits;
    const q = debouncedQuery.toLowerCase();
    return commits.filter(
      (c) =>
        c.message.toLowerCase().includes(q) || c.repo.toLowerCase().includes(q)
    );
  }, [commits, debouncedQuery]);

  const visibleCommits = useMemo(
    () => filteredCommits.slice(0, visibleCount),
    [filteredCommits, visibleCount]
  );

  const hasMore = visibleCount < filteredCommits.length;

  const handleLoadMore = useCallback(() => {
    setVisibleCount((prev) => prev + PAGE_SIZE);
  }, []);

  const handleClear = useCallback(() => {
    setSearchQuery("");
    setDebouncedQuery("");
  }, []);

  const handleToggle = useCallback(() => {
    setIsOpen((prev) => !prev);
  }, []);

  if (loading) {
    return <div className="dash-wait mt-6 h-[50px]" />;
  }

  if (commits.length === 0) {
    return null;
  }

  return (
    <div className="mt-6">
      <div className="nd-row">
        <div className="nd-field dash-search" role="search">
          <Search aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              const query = e.target.value;
              setSearchQuery(query);
              // Expand on typing without overriding a manual collapse.
              if (query.length > 0) setIsOpen(true);
            }}
            placeholder={t("commitSearch.placeholder")}
            aria-label={t("commitSearch.searchAria")}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={handleClear}
              aria-label={t("actions.clearSearch")}
              className="dash-close"
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={handleToggle}
          aria-label={
            isOpen
              ? t("commitSearch.collapseAria")
              : t("commitSearch.expandAria")
          }
          aria-expanded={isOpen}
          className="nd-line nd-chip !min-h-[50px]"
        >
          {t("commitSearch.commitCount", { count: commits.length })}
          <ChevronDown
            className={`h-5 w-5 ${isOpen ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {isOpen && (
        <div className="mt-5">
          <p aria-live="polite" className="mb-2">
            {debouncedQuery
              ? t("commitSearch.showingMatching", {
                  shown: Math.min(visibleCount, filteredCommits.length),
                  count: filteredCommits.length,
                  query: debouncedQuery,
                })
              : t("commitSearch.showing", {
                  shown: Math.min(visibleCount, commits.length),
                  count: commits.length,
                })}
          </p>

          {filteredCommits.length === 0 ? (
            <p className="py-4 text-lg text-[var(--foreground)]">
              {t("commitSearch.noMatches", { query: debouncedQuery })}
            </p>
          ) : (
            <>
              <ul className="dash-lines max-h-[26rem] overflow-y-auto">
                {visibleCommits.map((commit) => (
                  <li key={commit.sha}>
                    <a
                      href={commit.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span className="w-24">{commit.date}</span>
                      <b>
                        <HighlightMatch
                          text={commit.repo}
                          query={debouncedQuery}
                        />
                      </b>
                      <span>
                        <HighlightMatch
                          text={commit.message}
                          query={debouncedQuery}
                        />
                      </span>
                    </a>
                  </li>
                ))}
              </ul>

              {hasMore && (
                <button
                  type="button"
                  onClick={handleLoadMore}
                  className="nd-btn nd-btn-alt mt-5"
                >
                  {t("commitSearch.loadMore", {
                    count: filteredCommits.length - visibleCount,
                  })}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
