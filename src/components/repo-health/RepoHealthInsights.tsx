"use client";

import { memo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, Check, Info, type LucideIcon } from "lucide-react";
import type { HealthInsight } from "@/lib/repo-health-insights";

interface Props {
  insights: HealthInsight[];
}

const SEVERITY_STYLES: Record<
  HealthInsight["severity"],
  { tone: string; Icon: LucideIcon }
> = {
  warning: { tone: "var(--c-red)", Icon: AlertTriangle },
  info: { tone: "var(--c-gold)", Icon: Info },
  success: { tone: "var(--c-green)", Icon: Check },
};

/**
 * Rule-based recommendations panel.
 *
 * Each `HealthInsight` is colour-coded by severity.  The insights themselves are produced by `generateInsights()` in
 * `@/lib/repo-health-insights` and are fully data-driven.
 */
function RepoHealthInsights({ insights }: Props) {
  const t = useTranslations("repoHealth");
  const locale = useLocale();
  const numberFormatter = new Intl.NumberFormat(locale);

  if (insights.length === 0) {
    return (
      <section aria-label={t("insights.heading")}>
        <h3 className="nd-h3 mb-4">{t("insights.heading")}</h3>
        <p>{t("insights.empty")}</p>
      </section>
    );
  }

  const warnings = insights.filter((i) => i.severity === "warning");
  const infos = insights.filter((i) => i.severity === "info");
  const successes = insights.filter((i) => i.severity === "success");
  const ordered = [...warnings, ...infos, ...successes];

  return (
    <section aria-label={t("insights.heading")}>
      <h3 className="nd-h3 mb-7 flex flex-wrap items-baseline gap-x-5 gap-y-2">
        {t("insights.heading")}
        {warnings.length > 0 && (
          <span className="font-sans text-[17px] normal-case tracking-normal dash-ink [--ink:var(--c-red)]">
            {warnings.length === 1
              ? t("insights.actionsBadgeSingle", {
                  count: numberFormatter.format(warnings.length),
                })
              : t("insights.actionsBadgePlural", {
                  count: numberFormatter.format(warnings.length),
                })}
          </span>
        )}
      </h3>

      <ul className="health-advice" role="list">
        {ordered.map((insight) => {
          const styles = SEVERITY_STYLES[insight.severity];

          const title = insight.ruleKey
            ? t(`insights.rules.${insight.ruleKey}.title`)
            : insight.title;

          let description = insight.description;
          if (insight.ruleKey === "activeRepo") {
            const days = insight.params?.days;
            if (days === 0 || (typeof days === "number" && days <= 0)) {
              description = t("insights.rules.activeRepo.descriptionToday");
            } else {
              // A number, so the message can pick its plural form.
              description = t("insights.rules.activeRepo.descriptionDays", {
                days: typeof days === "number" ? days : Number(days),
              });
            }
          } else if (insight.ruleKey) {
            // Numbers stay numbers: the messages format them for the
            // locale and use them to pick plural forms.
            description = t(
              `insights.rules.${insight.ruleKey}.description`,
              insight.params ?? {}
            );
          }

          const metricLabel = insight.metricKey
            ? t(`insights.metricNames.${insight.metricKey}`)
            : insight.metric;

          return (
            <li key={insight.id} style={{ ["--tone" as string]: styles.tone }}>
              <strong>
                <styles.Icon aria-hidden="true" />
                {title}
              </strong>
              <p className="text-[17px]">{description}</p>
              <span className="nd-note">{metricLabel}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default memo(RepoHealthInsights);
