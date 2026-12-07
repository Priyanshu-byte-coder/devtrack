"use client";

import { useId, type CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";
import { TIER_THRESHOLDS, type Tier } from "@/lib/gamification/scoring";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import type { TierPlan } from "@/lib/gamification/tier-plan";

const CARD = "px-frame bg-[var(--card)] p-4 sm:p-5";
const LABEL =
  "font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--muted-foreground)]";
const HEADING =
  "mt-1 font-pixel text-xl uppercase text-[var(--card-foreground)]";

export default function NextTierQuestCard({
  tier,
  plan,
}: {
  tier: Tier;
  plan: TierPlan | null;
}) {
  const t = useTranslations("dashboard.nextTier");
  const locale = useLocale();
  const titleId = useId();
  const number = new Intl.NumberFormat(locale);

  if (!plan) {
    return (
      <section className={CARD} aria-labelledby={titleId}>
        <p className={LABEL}>{t("title")}</p>
        <h2 id={titleId} className={HEADING}>
          {t("topTierTitle", { tier: TIER_STYLE[tier].label })}
        </h2>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          {t("topTierDescription", {
            score: number.format(TIER_THRESHOLDS[tier]),
          })}
        </p>
      </section>
    );
  }

  const next = TIER_STYLE[plan.nextTier];
  const percent = Math.floor(plan.progress * 100);

  return (
    <section
      className={CARD}
      aria-labelledby={titleId}
      style={{ "--stat-c": next.accent } as CSSProperties}
    >
      <p className={LABEL}>{t("title")}</p>
      <h2 id={titleId} className={HEADING}>
        {t("pointsTo", {
          points: number.format(plan.pointsToGo),
          tier: next.label,
        })}
      </h2>
      <div
        role="progressbar"
        aria-label={t("progressLabel", { tier: next.label })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-3 h-2 bg-[var(--control)]"
      >
        <div
          className="h-full bg-[var(--stat-c)]"
          style={{ width: `${percent}%` }}
        />
      </div>

      {plan.steps.length > 0 ? (
        <>
          <p className="mt-3 text-sm text-[var(--muted-foreground)]">
            {t("anyOne")}
          </p>
          <ul className="mt-2 grid grid-cols-2 gap-2">
            {plan.steps.map(({ lever, amount }) => (
              <li key={lever} className="stat-cell p-3">
                <span className="stat-value stat-value-bright block text-lg">
                  {number.format(amount)}
                </span>
                <span className="text-xs text-[var(--muted-foreground)]">
                  {t(`levers.${lever}`, { count: amount })}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-3 text-sm text-[var(--muted-foreground)]">
          {t("outOfReach", { tier: next.label })}
        </p>
      )}
    </section>
  );
}
