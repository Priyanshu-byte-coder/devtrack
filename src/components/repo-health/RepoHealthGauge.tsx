"use client";

import { memo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { GRADE_COLOR } from "@/components/repo-health/grade-tone";

interface Props {
  score: number;
  grade: "green" | "yellow" | "red";
}

// Geometry. The arc is the top half of a circle centred on (CX, CY).
const CX = 100;
const CY = 92;
const R = 72;
const STROKE = 14;

// Standard-math polar → SVG cartesian (SVG y-axis is flipped)
const polar = (deg: number) => ({
  x: CX + R * Math.cos((deg * Math.PI) / 180),
  y: CY - R * Math.sin((deg * Math.PI) / 180),
});

const LEFT = polar(180);
const RIGHT = polar(0);
// sweep-flag 1 runs clockwise on screen, which from the left end goes up and
// over the top. With 0 the arc ran under the centre, outside the viewBox.
const TRACK_PATH = `M ${LEFT.x} ${LEFT.y} A ${R} ${R} 0 0 1 ${RIGHT.x} ${RIGHT.y}`;

/** The filled part of the arc for a 0-100 score, or null for nothing. */
export function gaugeFillPath(score: number): string | null {
  const pct = Math.max(0, Math.min(1, score / 100));
  if (pct === 0) return null;
  if (pct === 1) return TRACK_PATH;
  const end = polar(180 - pct * 180);
  // The fill spans at most 180°, so large-arc stays 0.
  return `M ${LEFT.x} ${LEFT.y} A ${R} ${R} 0 0 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/**
 * Semi-circle SVG gauge that displays the 0-100 composite health score.
 *
 * The filled arc grows from left (0) to right (100) along the top of the
 * semi-circle. Square ends keep it in line with the pixel look.
 */
function RepoHealthGauge({ score, grade }: Props) {
  const t = useTranslations("repoHealth");
  const locale = useLocale();
  const formattedScore = new Intl.NumberFormat(locale).format(score);
  const formattedMax = new Intl.NumberFormat(locale).format(100);
  const fillPath = gaugeFillPath(score);
  const color = GRADE_COLOR[grade] ?? GRADE_COLOR.red;

  return (
    <svg
      viewBox="20 12 160 92"
      className="w-full max-w-[200px]"
      role="img"
      aria-label={t("gauge.ariaLabel", {
        score: formattedScore,
        max: formattedMax,
      })}
    >
      <path
        d={TRACK_PATH}
        fill="none"
        stroke="var(--border)"
        strokeWidth={STROKE}
      />
      {fillPath && (
        <path d={fillPath} fill="none" stroke={color} strokeWidth={STROKE} />
      )}
      <text
        x={CX}
        y={CY - 22}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize="28"
        style={{
          fill: `oklch(from ${color} min(l, var(--text-l)) c h)`,
          fontFamily: "var(--font-pixel), ui-monospace, monospace",
        }}
        aria-hidden="true"
      >
        {formattedScore}
      </text>
      <text
        x={CX}
        y={CY + 2}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize="11"
        fill="var(--muted-foreground)"
        aria-hidden="true"
      >
        {t("gauge.outOf", { max: formattedMax })}
      </text>
    </svg>
  );
}

export default memo(RepoHealthGauge);
