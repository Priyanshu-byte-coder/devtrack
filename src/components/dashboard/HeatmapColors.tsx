import {
  getHeatmapThemeConfig,
  useHeatmapTheme,
  type HeatmapTheme,
} from "@/hooks/useHeatmapTheme";

/** Picks the colours of every heatmap, and shows what they mean. */
export default function HeatmapColors({
  label,
  names,
  less,
  more,
}: {
  label: string;
  names: Record<HeatmapTheme, string>;
  less: string;
  more: string;
}) {
  const { theme, setTheme, themeConfig } = useHeatmapTheme();
  const steps = [
    themeConfig.missed,
    themeConfig.levelOne,
    themeConfig.levelTwo,
    themeConfig.levelThree,
    themeConfig.levelFour,
  ];

  return (
    <div className="dash-colors">
      <div role="group" aria-label={label} className="dash-choice">
        {(Object.keys(names) as HeatmapTheme[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setTheme(key)}
            aria-pressed={theme === key}
            className="nd-line nd-chip"
            style={{ ["--line" as string]: getHeatmapThemeConfig(key).accent }}
          >
            {names[key]}
          </button>
        ))}
      </div>
      <p>
        {less}
        {steps.map((color) => (
          <i key={color} style={{ background: color }} />
        ))}
        {more}
      </p>
    </div>
  );
}
