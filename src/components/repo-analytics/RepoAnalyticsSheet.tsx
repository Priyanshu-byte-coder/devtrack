"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import Link from "@/components/Link";
import { ExternalLink, HeartPulse, X } from "lucide-react";
import ContributorStats from "./ContributorStats";
import { RepoAnalyticsResponse } from "@/lib/repo-analytics-types";
import { formatDisplayDate } from "@/lib/date-utils";
import { safeExternalHref } from "@/lib/safe-url";
import Facts from "@/components/dashboard/Facts";
import { WidgetMessage } from "@/components/dashboard/Widget";
import { ShownError, shownMessage } from "@/lib/shown-error";

interface RepoAnalyticsSheetProps {
  repoFullName: string | null;
  open: boolean;
  onClose: () => void;
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="dash-part">
      <h4 className="nd-title mb-4">{title}</h4>
      {children}
    </section>
  );
}

function CommitTimeline({
  timeline,
}: {
  timeline: RepoAnalyticsResponse["timeline"];
}) {
  const t = useTranslations("repositories");
  const peak = Math.max(1, ...timeline.map((t) => t.events));
  const total = timeline.reduce((sum, t) => sum + t.events, 0);
  if (total === 0) return <p>{t("analyticsSheet.noCommits")}</p>;
  return (
    <div>
      <div
        className="repo-weeks"
        role="img"
        aria-label={t("analyticsSheet.timelineAria", {
          entries: timeline
            .map((entry) =>
              t("analyticsSheet.timelineEntry", {
                date: entry.date,
                count: entry.events,
              })
            )
            .join(", "),
        })}
      >
        {timeline.map((entry) => (
          <i
            key={entry.date}
            data-on={entry.events > 0 || undefined}
            title={t("analyticsSheet.weekTitle", {
              date: entry.date,
              count: entry.events,
            })}
            style={{
              height: entry.events
                ? `${Math.max(10, (entry.events / peak) * 100)}%`
                : undefined,
            }}
          />
        ))}
      </div>
      <div className="mt-2 flex justify-between gap-4">
        <span>{timeline[0]?.date}</span>
        <span>{timeline.at(-1)?.date}</span>
      </div>
      <p className="mt-2 font-semibold text-[var(--foreground)]">
        {t("analyticsSheet.commitsIn12Weeks", { count: total })}
      </p>
    </div>
  );
}

export default function RepoAnalyticsSheet({
  repoFullName,
  open,
  onClose,
}: RepoAnalyticsSheetProps) {
  const t = useTranslations("repositories");
  const locale = useLocale();
  const [data, setData] = useState<RepoAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open || !repoFullName) return;
    setLoading(true);
    setError(null);
    setData(null);
    fetch(
      `/api/metrics/repo-analytics?repo=${encodeURIComponent(repoFullName)}`
    )
      .then((res) => {
        if (res.status === 429)
          throw new ShownError(t("analyticsSheet.rateLimitError"));
        if (!res.ok) throw new Error();
        return res.json();
      })
      .then((json: RepoAnalyticsResponse) => setData(json))
      .catch((e: unknown) =>
        setError(shownMessage(e, t("analyticsSheet.loadError")))
      )
      .finally(() => setLoading(false));
  }, [open, repoFullName, t]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  // Focus goes into the panel, and back to the button that opened it.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => opener?.focus?.();
  }, [open]);

  if (!open) return null;

  const overview = data?.overview;
  const number = (value: number | null) =>
    value === null ? "—" : Number(value).toLocaleString();

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/75"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t("analyticsSheet.sheetAria", {
          name: repoFullName ?? t("analyticsSheet.repository"),
        })}
        className="dash-sheet repo-sheet"
      >
        <div className="mb-7 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="nd-h3">{t("analyticsSheet.title")}</h3>
            <p className="mt-2 break-words text-lg font-semibold text-[var(--foreground)]">
              {repoFullName ?? t("analyticsSheet.repository")}
            </p>
            {overview?.description && (
              <p className="mt-1">{overview.description}</p>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t("analyticsSheet.close")}
            className="dash-close"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        {loading && (
          <div role="status" aria-busy="true">
            <span className="sr-only">{t("analyticsSheet.loading")}</span>
            <div aria-hidden="true" className="dash-wait h-96" />
          </div>
        )}

        {error && <WidgetMessage error>{error}</WidgetMessage>}

        {!loading && data && overview && (
          <div className="dash-parts !gap-11">
            <div>
              <Facts
                facts={[
                  {
                    label: t("analyticsSheet.stars"),
                    value: number(overview.stars),
                    color: "var(--c-gold)",
                  },
                  {
                    label: t("analyticsSheet.forks"),
                    value: number(overview.forks),
                    color: "var(--c-cyan)",
                  },
                  {
                    label: t("analyticsSheet.openIssues"),
                    value: number(overview.openIssues),
                    color: "var(--c-orange)",
                  },
                  {
                    label: t("analyticsSheet.prs"),
                    value: number(data.prActivity?.total ?? 0),
                    color: "var(--c-green)",
                  },
                ]}
              />
              <div className="dash-tags !mt-6">
                <span>{overview.license}</span>
                <span>
                  {t("analyticsSheet.branch", {
                    branch: overview.defaultBranch,
                  })}
                </span>
                <span>
                  {t("analyticsSheet.created", {
                    date: formatDisplayDate(overview.createdAt, locale),
                  })}
                </span>
                <span>
                  {t("analyticsSheet.updated", {
                    date: formatDisplayDate(overview.updatedAt, locale),
                  })}
                </span>
              </div>
            </div>

            <Panel title={t("analyticsSheet.commitsPerWeek")}>
              {data.statsBuilding ? (
                <p>{t("analyticsSheet.statsBuilding")}</p>
              ) : (
                <CommitTimeline timeline={data.timeline} />
              )}
            </Panel>

            <Panel title={t("analyticsSheet.languages")}>
              {data.languageBreakdown.length === 0 ? (
                <p>{t("analyticsSheet.noLanguageData")}</p>
              ) : (
                <>
                  <div className="dash-shares">
                    {data.languageBreakdown.map((l) => (
                      <div
                        key={l.name}
                        style={{
                          width: `${l.percentage}%`,
                          background: l.color,
                        }}
                        title={`${l.name} ${l.percentage}%`}
                      />
                    ))}
                  </div>
                  <ul className="repo-langs">
                    {data.languageBreakdown.slice(0, 6).map((l) => (
                      <li
                        key={l.name}
                        style={{ ["--tone" as string]: l.color }}
                      >
                        <i aria-hidden="true" />
                        <b>{l.percentage}%</b>
                        <span>{l.name}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Panel>

            <Panel title={t("analyticsSheet.topContributors")}>
              <ContributorStats contributors={data.contributors.slice(0, 6)} />
            </Panel>

            <div className="nd-row">
              <Link
                href="/dashboard/repo-health"
                className="nd-btn nd-btn-alt"
                style={{ ["--line" as string]: "var(--c-red)" }}
              >
                <HeartPulse className="h-5 w-5" aria-hidden="true" />
                {t("analyticsSheet.fullHealthCheck")}
              </Link>
              {repoFullName && (
                <a
                  href={safeExternalHref(`https://github.com/${repoFullName}`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="nd-btn nd-btn-alt"
                >
                  <ExternalLink className="h-5 w-5" aria-hidden="true" />
                  {t("analyticsSheet.openOnGitHub")}
                </a>
              )}
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
