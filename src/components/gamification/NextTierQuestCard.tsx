"use client";

import { useId } from "react";
import { useLocale, useTranslations } from "next-intl";
import { TIER_THRESHOLDS, type Tier } from "@/lib/gamification/scoring";
import Widget from "@/components/dashboard/Widget";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import type { TierPlan } from "@/lib/gamification/tier-plan";

export default function NextTierQuestCard({
  tier,
  plan,
}: {
  tier: Tier;
  plan: TierPlan | null;
}) {
  const t = useTranslations("dashboard.nextTier");
  const tiers = useTranslations("hq.tiers");
  const locale = useLocale();
  const titleId = useId();
  const number = new Intl.NumberFormat(locale);

  if (!plan) {
    return (
      <Widget
        title={t("topTierTitle", { tier: tiers(tier) })}
        headingId={titleId}
        tone={TIER_STYLE[tier].accent}
      >
        <p className="text-lg">
          {t("topTierDescription", {
            score: number.format(TIER_THRESHOLDS[tier]),
          })}
        </p>
      </Widget>
    );
  }

  const next = TIER_STYLE[plan.nextTier];
  const percent = Math.floor(plan.progress * 100);

  return (
    <Widget
      title={t("pointsTo", {
        points: number.format(plan.pointsToGo),
        tier: tiers(plan.nextTier),
      })}
      headingId={titleId}
      tone={next.accent}
    >
      <div
        role="progressbar"
        aria-label={t("progressLabel", { tier: tiers(plan.nextTier) })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="dash-meter"
      >
        <span style={{ width: `${percent}%` }} />
      </div>

      {plan.steps.length > 0 ? (
        <>
          <p className="mb-5 mt-5 text-lg">{t("anyOne")}</p>
          <ul className="nd-stats">
            {plan.steps.map(({ lever, amount }) => (
              <li key={lever}>
                <b>{number.format(amount)}</b>
                <span>{t(`levers.${lever}`, { count: amount })}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-5 text-lg">
          {t("outOfReach", { tier: tiers(plan.nextTier) })}
        </p>
      )}
    </Widget>
  );
}
