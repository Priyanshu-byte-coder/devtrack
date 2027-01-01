import { ICONS } from "@/components/landing/arcade/stage/pixels";
import { frameToPaths } from "@/components/buddy/sprites";

/** The landing's flame, dark enough to stand out on the band. */
const FLAME = {
  px: ICONS[0].px,
  pal: { "#": "#1b0c02", o: "#ffd21a", w: "#fff7dc" },
};

/** The streak, on a band of its own across the page. */
export default function StreakBand({
  current,
  others,
  warning,
}: {
  current: number;
  /** The rest of the streak's numbers, already formatted. */
  others: Array<{ label: string; value: string }>;
  warning?: string | null;
}) {
  return (
    <section
      className="nd-bleed pf-streak"
      aria-label="Streaks"
      data-cold={current === 0 || undefined}
    >
      <div>
        <svg
          viewBox={`0 0 ${FLAME.px[0].length} ${FLAME.px.length}`}
          shapeRendering="crispEdges"
          aria-hidden="true"
        >
          {frameToPaths(FLAME.px, FLAME.pal).map((path) => (
            <path key={path.color} d={path.d} fill={path.color} />
          ))}
        </svg>
        <h2>
          <b>{current.toLocaleString("en-US")}</b> day streak
        </h2>
        <dl>
          {others.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {warning && <p role="status">{warning}</p>}
    </section>
  );
}
