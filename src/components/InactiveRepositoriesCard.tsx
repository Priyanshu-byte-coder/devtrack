"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useAccount } from "@/components/AccountContext";
import type { InactiveRepo } from "@/types/inactive-repos";
import { RefreshCw } from "lucide-react";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";

const THRESHOLDS = [30, 60, 90] as const;
type ThresholdDays = (typeof THRESHOLDS)[number];

function formatLastActive(
  value: string,
  locale: string,
  unknownText: string
): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return unknownText;
  }

  return date.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function InactiveRepositoriesCard() {
  const { selectedAccount } = useAccount();
  const t = useTranslations("repositories");
  const locale = useLocale();
  const numberFormat = new Intl.NumberFormat(locale);
  const [thresholdDays, setThresholdDays] = useState<ThresholdDays>(30);
  const [repos, setRepos] = useState<InactiveRepo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const formatVisibility = useCallback(
    (value: InactiveRepo["visibility"]): string => {
      if (value === "public") {
        return t("inactiveRepos.visibility.public");
      }
      if (value === "private") {
        return t("inactiveRepos.visibility.private");
      }
      if (value === "internal") {
        return t("inactiveRepos.visibility.internal");
      }
      return t("inactiveRepos.visibility.unknown");
    },
    [t]
  );

  const fetchInactiveRepos = useCallback(() => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    const accountParam =
      selectedAccount !== null
        ? `&accountId=${encodeURIComponent(selectedAccount)}`
        : "";

    fetch(`/api/metrics/inactive-repos?days=${thresholdDays}${accountParam}`)
      .then((response) => {
        if (!response.ok) {
          throw new Error("API error");
        }

        return response.json();
      })
      .then((payload: { repos?: InactiveRepo[] }) => {
        if (requestId !== requestIdRef.current) return;
        setRepos(payload.repos ?? []);
      })
      .catch(() => {
        if (requestId !== requestIdRef.current) return;
        setError(t("inactiveRepos.failedToLoad"));
      })
      .finally(() => {
        if (requestId === requestIdRef.current) setLoading(false);
      });
  }, [selectedAccount, thresholdDays, t]);

  useEffect(() => {
    fetchInactiveRepos();
    return () => {
      requestIdRef.current += 1;
    };
  }, [fetchInactiveRepos]);

  return (
    <Widget
      title={t("inactiveRepos.title")}
      tone="var(--c-red)"
      controls={
        <>
          <span className="nd-line nd-chip dash-select">
            <select
              value={thresholdDays}
              onChange={(event) =>
                setThresholdDays(Number(event.target.value) as ThresholdDays)
              }
              aria-label={t("inactiveRepos.thresholdAria")}
            >
              {THRESHOLDS.map((days) => (
                <option key={days} value={days}>
                  {t("inactiveRepos.thresholdOption", {
                    days: numberFormat.format(days),
                  })}
                </option>
              ))}
            </select>
          </span>
          <button
            type="button"
            onClick={fetchInactiveRepos}
            disabled={loading}
            aria-label={t("inactiveRepos.refreshAria")}
            className="nd-line nd-chip"
          >
            <RefreshCw
              aria-hidden="true"
              className={`h-5 w-5 ${loading ? "motion-safe:animate-spin" : ""}`}
            />
            <span>{t("actions.refresh")}</span>
          </button>
        </>
      }
    >
      {loading ? (
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{t("inactiveRepos.loading")}</span>
          <div aria-hidden="true" className="dash-wait h-56" />
        </div>
      ) : error ? (
        <WidgetMessage
          error
          action={
            <button
              type="button"
              onClick={fetchInactiveRepos}
              className="nd-line nd-chip"
            >
              {t("actions.tryAgain")}
            </button>
          }
        >
          {error}
        </WidgetMessage>
      ) : repos.length === 0 ? (
        <WidgetMessage>{t("inactiveRepos.noInactive")}</WidgetMessage>
      ) : (
        <ul className="repo-quiet">
          {repos.map((repo) => (
            <li key={repo.name}>
              <a href={repo.url} target="_blank" rel="noopener noreferrer">
                <strong>{repo.name}</strong>
                <b>
                  {t("inactiveRepos.inactiveDays", {
                    days: numberFormat.format(repo.inactiveDays),
                  })}
                </b>
                <span>
                  {formatVisibility(repo.visibility)} ·{" "}
                  {t("inactiveRepos.lastActive", {
                    date: formatLastActive(
                      repo.lastActiveAt,
                      locale,
                      t("inactiveRepos.unknownDate")
                    ),
                  })}
                </span>
                <span>{t("inactiveRepos.openOnGithub")}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}
