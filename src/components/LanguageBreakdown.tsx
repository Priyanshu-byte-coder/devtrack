"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useAccount } from "@/components/AccountContext";
import { useDashboardWidgetA11y } from "@/components/dashboard/DashboardWidgetA11yContext";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { languageColor } from "@/lib/language-colors";
import "@/components/dashboard/parts.css";
import "@/components/dashboard/repos/repos.css";

interface Language {
  name: string;
  bytes: number;
  percentage: number;
}

export default function LanguageBreakdown() {
  const { selectedAccount } = useAccount();
  const t = useTranslations("dashboard.languageBreakdown");
  const how = useTranslations("languageShares");
  const hq = useTranslations("hq");
  const [languages, setLanguages] = useState<Language[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const { setSummary, setIsUpdating } =
    useDashboardWidgetA11y("language-breakdown");

  useEffect(() => {
    setIsUpdating(loading);
  }, [loading, setIsUpdating]);

  useEffect(() => {
    if (languages.length === 0) {
      setSummary(null);
      return;
    }
    const top = languages[0];
    setSummary(
      t("summary", {
        language: top.name,
        percentage: String(top.percentage),
        count: languages.length,
      })
    );
  }, [languages, setSummary, t]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    const url =
      selectedAccount !== null
        ? `/api/metrics/languages?accountId=${encodeURIComponent(selectedAccount)}`
        : "/api/metrics/languages";
    fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error("API error");
        return r.json();
      })
      .then((d: { languages: Language[] }) => {
        if (active) setLanguages(d.languages ?? []);
      })
      .catch(() => {
        if (active) {
          setError(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedAccount]);

  const MAX_DISPLAY = 6;

  // Step 1: merge languages whose share is < 1% into an "Others" bucket.
  // Step 2: cap named languages at MAX_DISPLAY; anything beyond that rank
  // also collapses into "Others". This prevents the legend from growing
  // unboundedly and overflowing the card when a user has 10+ languages.
  const { named, othersBytes, othersPercentage } = languages.reduce<{
    named: Language[];
    othersBytes: number;
    othersPercentage: number;
  }>(
    (acc, lang, idx) => {
      if (lang.percentage < 1 || idx >= MAX_DISPLAY) {
        acc.othersBytes += lang.bytes;
        acc.othersPercentage += lang.percentage;
      } else {
        acc.named.push(lang);
      }
      return acc;
    },
    { named: [], othersBytes: 0, othersPercentage: 0 }
  );

  // Absorb any rounding remainder so the donut stays visually complete.
  const namedTotal = named.reduce((s, l) => s + l.percentage, 0);
  const remainder = 100 - namedTotal - othersPercentage;
  const finalOthersPct =
    Math.round((othersPercentage + Math.max(remainder, 0)) * 10) / 10;

  const chartData: Language[] = [...named];
  if (finalOthersPct > 0 || othersBytes > 0) {
    chartData.push({
      name: hq("otherLanguages"),
      bytes: othersBytes,
      percentage: finalOthersPct,
    });
  }

  return (
    <Widget
      title={t("title")}
      tone="var(--c-purple)"
      controls={
        !loading &&
        languages.length > 0 && (
          <span>{t("count", { count: languages.length })}</span>
        )
      }
    >
      {loading ? (
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{t("loading")}</span>
          <div aria-hidden="true" className="dash-wait h-56" />
        </div>
      ) : error ? (
        <WidgetMessage error>{t("error")}</WidgetMessage>
      ) : languages.length === 0 ? (
        <WidgetMessage
          action={
            <a
              href="https://github.com/new"
              target="_blank"
              rel="noopener noreferrer"
              className="nd-btn nd-btn-alt"
              style={{ ["--line" as string]: "var(--c-purple)" }}
            >
              {t("createRepository")}
            </a>
          }
        >
          <h3 className="nd-h3">{t("emptyTitle")}</h3>
          <p className="mt-2">{t("emptyBody")}</p>
        </WidgetMessage>
      ) : (
        <>
          {/* Every language's share, side by side. */}
          <div
            className="dash-shares"
            role="img"
            aria-label={chartData
              .map((lang) => `${lang.name} ${lang.percentage}%`)
              .join(", ")}
          >
            {chartData.map((lang) => (
              <span
                key={lang.name}
                title={`${lang.name} ${lang.percentage}%`}
                style={{
                  width: `${lang.percentage}%`,
                  background: languageColor(lang.name),
                }}
              />
            ))}
          </div>

          <ul className="repo-langs">
            {chartData.map((lang) => (
              <li
                key={lang.name}
                style={{ ["--tone" as string]: languageColor(lang.name) }}
              >
                <i aria-hidden="true" />
                <b>{lang.percentage}%</b>
                <span>{lang.name}</span>
              </li>
            ))}
          </ul>

          <details className="repo-how">
            <summary>{how("infoLabel")}</summary>
            <p>{how("body")}</p>
            <p className="whitespace-pre-line">{how("example")}</p>
            <p>{how("scopeRecent")}</p>
          </details>
        </>
      )}
    </Widget>
  );
}
