import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { TrackResult } from "@/lib/gamification/achievements";
import { BADGE_H, BADGE_W, badgePaths } from "@/lib/gamification/badge-sprite";
import type { Tier } from "@/lib/gamification/scoring";
import { TIER_STYLE } from "./tier-style";
import "./badges.css";

/** Better badges are bigger ones, in whole pixels so they stay crisp. */
const PIXEL: Record<Tier | "none", number> = {
  none: 5,
  bronze: 5,
  silver: 5,
  gold: 6,
  platinum: 6,
  diamond: 6,
  legend: 7,
};

export function BadgeCup({ r }: { r: TrackResult }) {
  const pixel = PIXEL[r.tier ?? "none"];
  return (
    <svg
      className="badge-cup"
      viewBox={`0 0 ${BADGE_W} ${BADGE_H}`}
      width={BADGE_W * pixel}
      height={BADGE_H * pixel}
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {badgePaths(r.track.id, r.tier).map(({ fill, d }) => (
        <path key={fill} d={d} fill={fill} />
      ))}
    </svg>
  );
}

/** The member's number, with its unit when the badge's name doesn't say it. */
export function BadgeValue({ r }: { r: TrackResult }) {
  const t = useTranslations("badges");
  if (r.value === null) return "–";
  return t.rich(`value.${r.track.id}`, {
    n: r.value,
    unit: (text: ReactNode) => <small>{text}</small>,
  });
}

/** The tag on the badge that is closest to its next tier. */
export function ClosestTag({ r }: { r: TrackResult }) {
  const t = useTranslations("badges");
  return (
    <p className="badge-closest" data-tier={r.next?.tier}>
      {t("closest")}
    </p>
  );
}

/** How far along the next tier is, and exactly what it still takes. */
export function BadgeProgress({ r }: { r: TrackResult }) {
  const tiers = useTranslations("hq.tiers");
  const t = useTranslations("badges");
  const pct = Math.floor(r.progress * 100);
  const tier = r.next && tiers(r.next.tier);
  const badge = t(`name.${r.track.id}`);
  return (
    <>
      <div
        className="badge-meter"
        data-tier={r.next?.tier ?? r.tier ?? "none"}
        role="progressbar"
        aria-label={
          tier ? t("progressTo", { badge, tier }) : t("completed", { badge })
        }
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="badge-next">
        {r.next
          ? t(`next.${r.track.id}`, {
              tier: tier ?? "",
              target: r.next.target,
              left: r.next.target - (r.value ?? 0),
              started: r.value ? "yes" : "no",
            })
          : t("complete")}
      </p>
    </>
  );
}
