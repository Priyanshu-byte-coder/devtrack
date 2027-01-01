"use client";

import { memo } from "react";
import { useTranslations } from "next-intl";
import {
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  ResponsiveContainer,
} from "recharts";
import { TRAITS, traitScores } from "@/components/dashboard/mind/traits";
import type { PersonalityReport } from "@/lib/personality-analysis";

interface Props {
  report: PersonalityReport;
}

/** A trait's name beside its corner, one word to a line so it fits a phone. */
function TraitName({
  x = 0,
  y = 0,
  textAnchor,
  payload,
}: {
  x?: number;
  y?: number;
  textAnchor?: "start" | "middle" | "end";
  payload?: { value: string };
}) {
  const words = payload?.value.split(" ") ?? [];
  const middle = textAnchor === "middle";
  return (
    <text x={x} y={y} textAnchor={textAnchor} fontSize={16} fill="#e6e0f5">
      {(middle ? [words.join(" ")] : words).map((word, i) => (
        <tspan key={word} x={x} dy={i ? 19 : 4}>
          {word}
        </tspan>
      ))}
    </text>
  );
}

/** The five trait scores as one shape. */
function PersonalityRadar({ report }: Props) {
  const t = useTranslations("personality");
  const scores = traitScores(report);
  const data = TRAITS.map(({ key }, i) => ({
    metric: t(`radar.metrics.${key}`),
    value: scores[i],
  }));
  const color = "var(--nav-c)";

  return (
    <ResponsiveContainer width="100%" height={290}>
      <RadarChart
        data={data}
        outerRadius="60%"
        margin={{ top: 10, right: 40, bottom: 10, left: 40 }}
        aria-label={t("radar.ariaLabel")}
      >
        <PolarGrid stroke="#3a3350" />
        <PolarAngleAxis dataKey="metric" tick={<TraitName />} />
        <Radar
          name={t("radar.scoreLabel")}
          dataKey="value"
          stroke={color}
          fill={color}
          fillOpacity={0.45}
          strokeWidth={4}
          dot={{ r: 5, fill: color, strokeWidth: 0 }}
        />
      </RadarChart>
    </ResponsiveContainer>
  );
}

export default memo(PersonalityRadar);
