"use client";

import { memo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, Check, Info, type LucideIcon } from "lucide-react";
import type { HealthInsight } from "@/lib/repo-health-insights";
import { hudLabelClass } from "@/components/ui/arcade";

interface Props {
  insights: HealthInsight[];
}

const SEVERITY_STYLES: Record<
  HealthInsight["severity"],
  { box: string; text: string; Icon: LucideIcon }
> = {
  warning: {
    box: "border-destructive/40 bg-destructive/10",
    text: "text-[var(--destructive)]",
    Icon: AlertTriangle,
  },
  info: {
    box: "border-warning/40 bg-warning/10",
    text: "text-[var(--warning)]",
    Icon: Info,
  },
  success: {
    box: "border-success/40 bg-success/10",
    text: "text-[var(--success)]",
    Icon: Check,
  },
};

/**
 * Rule-based recommendations panel.
 *
 * Each `HealthInsight` is rendered as a bordered box colour-coded by
 * severity.  The insights themselves are produced by `generateInsights()` in
 * `@/lib/repo-health-insights` and are fully data-driven.
 */
function RepoHealthInsights({ insights }: Props) {
  const t = useTranslations("repoHealth");
  const locale = useLocale();
  const numberFormatter = new Intl.NumberFormat(locale);

  if (insights.length === 0) {
    return (
      <section aria-label={t("insights.heading")}>
        <h3 className={`mb-3 ${hudLabelClass}`}>{t("insights.heading")}</h3>
        <p className="text-sm text-[var(--muted-foreground)]">
          {t("insights.empty")}
        </p>
      </section>
    );
  }

  const warnings = insights.filter((i) => i.severity === "warning");
  const infos = insights.filter((i) => i.severity === "info");
  const successes = insights.filter((i) => i.severity === "success");
  const ordered = [...warnings, ...infos, ...successes];

  return (
    <section aria-label={t("insights.heading")}>
      <h3 className={`mb-3 flex flex-wrap items-center gap-2 ${hudLabelClass}`}>
        {t("insights.heading")}
        {warnings.length > 0 && (
          <span className="inline-flex items-center border border-destructive/40 bg-destructive/15 px-1.5 py-0.5 font-sans text-[11px] normal-case tracking-normal text-[var(--destructive)]">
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

      <ul className="space-y-2" role="list">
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
            <li
              key={insight.id}
              className={`border-2 px-3 py-2.5 ${styles.box}`}
            >
              <div className="flex items-start gap-2">
                <styles.Icon
                  size={14}
                  className={`mt-px shrink-0 ${styles.text}`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className={`text-xs font-semibold ${styles.text}`}>
                    {title}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                    {description}
                  </p>
                  <span className="mt-1 inline-block text-[10px] font-medium uppercase tracking-wide text-muted-foreground/70">
                    {metricLabel}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default memo(RepoHealthInsights);
