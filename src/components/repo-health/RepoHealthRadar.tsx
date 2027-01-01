"use client";

import { memo, useMemo } from "react";
import { useTranslations } from "next-intl";
import {
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  ResponsiveContainer,
} from "recharts";
import type { RadarDatum } from "@/lib/repo-health-insights";
import { GRADE_COLOR } from "@/components/repo-health/grade-tone";

interface Props {
  data: RadarDatum[];
  grade: "green" | "yellow" | "red";
}

const METRIC_KEY_MAP: Record<
  string,
  "commits" | "prRate" | "prSpeed" | "issues" | "activity"
> = {
  Commits: "commits",
  "PR Rate": "prRate",
  "PR Speed": "prSpeed",
  Issues: "issues",
  Activity: "activity",
};

/**
 * Radar chart visualising the five health sub-scores, each normalised to
 * 0-100 so the axes are visually balanced regardless of their differing
 * maximum weights (25 / 25 / 20 / 15 / 15 pts).
 */
function RepoHealthRadar({ data, grade }: Props) {
  const t = useTranslations("repoHealth");
  const color = GRADE_COLOR[grade] ?? GRADE_COLOR.red;

  const localizedData = useMemo(() => {
    return data.map((d) => {
      const metricKey = METRIC_KEY_MAP[d.metric];
      return {
        ...d,
        metric: metricKey ? t(`radar.metrics.${metricKey}`) : d.metric,
      };
    });
  }, [data, t]);

  return (
    <ResponsiveContainer width="100%" height={290}>
      <RadarChart
        data={localizedData}
        margin={{ top: 10, right: 44, bottom: 10, left: 44 }}
        aria-label={t("radar.ariaLabel")}
      >
        <PolarGrid stroke="#2b3350" />
        <PolarAngleAxis
          dataKey="metric"
          tick={{
            fontSize: 16,
            fill: "#d5daea",
          }}
        />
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

export default memo(RepoHealthRadar);
