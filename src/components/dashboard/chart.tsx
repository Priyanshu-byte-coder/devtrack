/** The shared look of the dashboard's Recharts charts. Spread onto the parts. */

export const CHART_GRID = { stroke: "#1d2335", vertical: false };

export const CHART_AXIS = {
  stroke: "#3a4260",
  tick: { fill: "#b9bece", fontSize: 15 },
  tickLine: false,
  axisLine: false,
  tickMargin: 10,
};

export const CHART_TOOLTIP = {
  cursor: { fill: "#161b2c", stroke: "#161b2c" },
  wrapperStyle: { zIndex: 5, outline: "none" },
  contentStyle: {
    background: "#f1f4ff",
    border: 0,
    borderRadius: 0,
    color: "#05070f",
    fontSize: 16,
  },
  itemStyle: { color: "#05070f", fontWeight: 600, padding: 0 },
  labelStyle: { color: "#05070f" },
};

const GAP = 3;

/**
 * A bar built of stacked blocks, about 13px each. They stretch a little so
 * the bar still ends exactly at its value.
 */
export function BlockBar({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  fill,
}: {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
}) {
  if (!(height > 0)) return null;
  const count = Math.max(1, Math.round(height / 16));
  const step = (height + GAP) / count;
  const blocks = Array.from(
    { length: count },
    (_, i) => `M${x} ${y + i * step}h${width}v${step - GAP}h${-width}z`
  );
  return <path d={blocks.join("")} fill={fill} />;
}

/** "2026-12-30" as "Dec 30" in the reader's language. */
export function chartDay(locale: string) {
  const format = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return (day: string) => {
    const date = new Date(day);
    return Number.isNaN(date.getTime()) ? day : format.format(date);
  };
}
