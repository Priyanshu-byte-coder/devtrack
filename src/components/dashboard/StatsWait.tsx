import NumberWait from "@/components/shell/NumberWait";

/** A hero's numbers while they load, with their labels already in place. */
export default function StatsWait({
  stats,
}: {
  /** `ink` as in .dash-ink; without it the number is in the text colour. */
  stats: { label: string; ink?: string }[];
}) {
  return (
    <ul className="nd-stats" aria-busy="true">
      {stats.map(({ label, ink }) => (
        <li key={label}>
          <b
            className={ink && "dash-ink"}
            style={ink ? { ["--ink" as string]: ink } : undefined}
          >
            <NumberWait />
          </b>
          {label}
        </li>
      ))}
    </ul>
  );
}
