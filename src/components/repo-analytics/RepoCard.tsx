"use client";

import { BarChart3, ExternalLink } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ExplorerRepoCardData } from "@/lib/repo-analytics-types";
import { formatRelativeDate } from "@/lib/date-utils";
import { safeExternalHref } from "@/lib/safe-url";
import { languageColor } from "@/lib/language-colors";

interface RepoCardProps {
  repo: ExplorerRepoCardData;
  onViewAnalytics: (repo: ExplorerRepoCardData) => void;
}

// The API sends English short weekday names ("Mon"); 1 January 2023 was a
// Sunday, so index 0..6 maps to Sunday..Saturday for Intl formatting.
const SHORT_DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function localizeDay(day: string, locale: string) {
  const index = SHORT_DAY_NAMES.indexOf(day);
  if (index < 0) return day;
  return new Intl.DateTimeFormat(locale, { weekday: "short" }).format(
    new Date(2023, 0, 1 + index)
  );
}

export default function RepoCard({ repo, onViewAnalytics }: RepoCardProps) {
  const t = useTranslations("repositories.carousel");
  const locale = useLocale();
  const activity = Array.isArray(repo.activity7d) ? repo.activity7d : [];
  const activeDays = activity.filter((day) => day.commits > 0).length;
  const peak = Math.max(1, ...activity.map((d) => d.commits));
  const days = activity.map((d) => ({
    ...d,
    label: localizeDay(d.day, locale),
  }));
  return (
    <article
      style={{ ["--tone" as string]: languageColor(repo.primaryLanguage) }}
    >
      <h3 className="dash-name" title={repo.fullName}>
        {repo.name}
      </h3>
      <div className="dash-tags">
        <span className="inline-flex items-center gap-2 text-[var(--foreground)]">
          <i className="h-3.5 w-3.5 bg-[var(--tone)]" />
          {repo.primaryLanguage ?? t("card.noLanguage")}
        </span>
        <span>
          {t("card.updated", {
            when: formatRelativeDate(repo.updatedAt, locale),
          })}
        </span>
      </div>

      <ul className="nd-stats mt-5">
        <li>
          <b>{repo.commitCount}</b>
          {t("card.commits30d")}
        </li>
        <li>
          <b>{activeDays}/7</b>
          {t("statActiveThisWeek")}
        </li>
      </ul>

      <ol
        className="repo-days"
        role="img"
        aria-label={t("card.activityAria", {
          days: days.map((d) => `${d.label} ${d.commits}`).join(", "),
        })}
      >
        {days.map((d, i) => (
          <li
            key={`${d.day}-${i}`}
            title={t("card.dayTitle", { day: d.label, count: d.commits })}
          >
            <i
              data-on={d.commits > 0 || undefined}
              style={{
                height: d.commits
                  ? `${Math.max(18, (d.commits / peak) * 100)}%`
                  : undefined,
              }}
            />
            <span>{d.label.slice(0, 1)}</span>
          </li>
        ))}
      </ol>

      <div className="nd-row">
        <button
          type="button"
          onClick={() => onViewAnalytics(repo)}
          className="nd-btn nd-btn-alt !min-h-11"
          style={{ ["--line" as string]: "var(--nav-c)" }}
        >
          <BarChart3 className="h-5 w-5" aria-hidden="true" />
          {t("card.analytics")}
        </button>
        <a
          href={safeExternalHref(repo.htmlUrl)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("card.openOnGithubAria", { name: repo.fullName })}
          className="nd-line dash-tool"
        >
          <ExternalLink aria-hidden="true" />
        </a>
      </div>
    </article>
  );
}
