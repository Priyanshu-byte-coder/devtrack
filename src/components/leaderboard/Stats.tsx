export type Stat = { value: string; label: string };

/** The numbers behind a player's rank, in one line. */
export default function Stats({ stats }: { stats: Stat[] }) {
  return (
    <ul className="lb-stats">
      {stats.map((stat) => (
        <li key={stat.label}>
          <b>{stat.value}</b> {stat.label}
        </li>
      ))}
    </ul>
  );
}
