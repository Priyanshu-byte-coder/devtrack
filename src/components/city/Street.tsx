import type { CSSProperties, ReactNode } from "react";
import Link from "@/components/Link";
import type { Neighbour } from "@/lib/neighbours";
import { House } from "./Iso";
import css from "./city.module.css";

const fmt = new Intl.NumberFormat("en-US");

/**
 * A player and the ranks on either side of them as a street, climbing to the
 * right. The player's own building is the orange one.
 */
export default function Street({
  neighbours,
  children,
}: {
  /** In rank order, best first. */
  neighbours: Neighbour[];
  /** The heading over the street. */
  children: ReactNode;
}) {
  const street = [...neighbours].reverse();
  const low = street[0].score;
  const spread = street[street.length - 1].score - low || 1;
  return (
    <section aria-label="Neighbours by rank" className={css.street}>
      <header>{children}</header>
      <ol style={{ "--n": street.length } as CSSProperties}>
        {street.map(({ rank, username, score, you }) => (
          <li key={username} aria-current={you || undefined}>
            <House share={(score - low) / spread} seed={rank} you={you} />
            <div>
              <span className={css.place} data-you={you ? "" : undefined}>
                <span className="sr-only">Rank </span>
                {fmt.format(rank)}
              </span>
              {you ? (
                <b>@{username}</b>
              ) : (
                <Link href={`/u/${username.toLowerCase()}`}>@{username}</Link>
              )}
              <span>{fmt.format(score)}</span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
