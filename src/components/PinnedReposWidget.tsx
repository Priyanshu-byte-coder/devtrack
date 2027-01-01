"use client";

import { useEffect, useState, useCallback } from "react";
import { useTranslations } from "next-intl";
import { ExternalLink, GitFork, Star } from "lucide-react";
import Link from "@/components/Link";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import type { PinnedRepoDetails } from "@/lib/pinned-repos";

interface PinnedReposWidgetProps {
  initialRepos?: PinnedRepoDetails[];
  isPublic?: boolean;
}

export default function PinnedReposWidget({
  initialRepos,
  isPublic = false,
}: PinnedReposWidgetProps) {
  const t = useTranslations("repositories");
  const [repos, setRepos] = useState<PinnedRepoDetails[]>(initialRepos ?? []);
  const [loading, setLoading] = useState(!initialRepos);
  const [error, setError] = useState(false);

  const fetchDetails = useCallback(async () => {
    if (isPublic) return;
    setLoading(true);
    setError(false);
    try {
      const res = await fetch("/api/user/pinned-repos/details");
      if (!res.ok) throw new Error("Failed to fetch");
      const data = await res.json();
      setRepos(data.pinnedRepos ?? []);
    } catch (err) {
      console.error(err);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [isPublic]);

  useEffect(() => {
    if (!initialRepos) {
      fetchDetails();
    } else {
      setRepos(initialRepos);
    }
  }, [initialRepos, fetchDetails]);

  // Nothing to show on a public profile without pins.
  if (!loading && !error && repos.length === 0 && isPublic) return null;

  const settings = (label: string) => (
    <Link
      href="/dashboard/settings"
      className="nd-btn nd-btn-alt"
      style={{ ["--line" as string]: "var(--c-gold)" }}
    >
      {label}
    </Link>
  );

  return (
    <Widget
      title={t("pinned.title")}
      tone="var(--c-orange)"
      controls={
        !loading &&
        !error &&
        repos.length > 0 &&
        !isPublic &&
        settings(t("pinned.managePins"))
      }
    >
      {loading ? (
        <div aria-hidden="true" className="dash-wait h-56" />
      ) : error ? (
        <WidgetMessage
          error
          action={
            !isPublic && (
              <button
                type="button"
                onClick={fetchDetails}
                className="nd-line nd-chip"
              >
                {t("pinned.retry")}
              </button>
            )
          }
        >
          {t("pinned.failedToLoad")}
        </WidgetMessage>
      ) : repos.length === 0 ? (
        <WidgetMessage action={settings(t("pinned.goToSettings"))}>
          <h3 className="nd-h3">{t("pinned.emptyTitle")}</h3>
          <p className="mt-2">{t("pinned.emptyDescription")}</p>
        </WidgetMessage>
      ) : (
        <div className="repo-tiles">
          {repos.map((repo) => {
            const [owner = "", shortName = repo.name] = repo.name.split("/");
            const days = repo.sparkline || Array(30).fill(0);
            const peak = Math.max(...days, 1);

            return (
              <article
                key={repo.name}
                style={{
                  ["--tone" as string]:
                    repo.primaryLanguage?.color ?? "var(--c-orange)",
                }}
              >
                <h3 className="dash-name">{shortName}</h3>
                <div className="dash-tags">
                  <span>{t("pinned.byOwner", { owner })}</span>
                  {repo.primaryLanguage && (
                    <span className="inline-flex items-center gap-2">
                      <i className="h-3.5 w-3.5 bg-[var(--tone)]" />
                      {repo.primaryLanguage.name}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <Star className="h-4 w-4 fill-[var(--c-gold)] text-[var(--c-gold)]" />
                    {repo.stargazerCount}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <GitFork className="h-4 w-4" />
                    {repo.forkCount}
                  </span>
                </div>
                <p className="mt-3 text-[17px]">
                  {repo.description ?? t("pinned.noDescription")}
                </p>
                <div
                  className="repo-weeks !mt-5 !h-20"
                  title={t("pinned.sparklineTitle")}
                >
                  {days.map((count, day) => (
                    <i
                      key={day}
                      data-on={count > 0 || undefined}
                      style={{
                        height: count
                          ? `${Math.max(20, (count / peak) * 100)}%`
                          : undefined,
                      }}
                    />
                  ))}
                </div>
                <p className="mb-5 mt-2">
                  <b className="text-[var(--foreground)]">
                    {t("pinned.commitCount", {
                      count: days.reduce((a, b) => a + b, 0),
                    })}
                  </b>{" "}
                  · {t("pinned.activity30d")}
                </p>
                <a
                  href={repo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="nd-line nd-chip !min-h-11"
                >
                  <ExternalLink aria-hidden="true" className="h-5 w-5" />
                  {t("actions.openInGithub")}
                </a>
              </article>
            );
          })}
        </div>
      )}
    </Widget>
  );
}
