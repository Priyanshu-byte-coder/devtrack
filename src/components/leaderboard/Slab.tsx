import type { ReactNode } from "react";
import Link from "@/components/Link";
import { frameToPaths } from "@/components/buddy/sprites";

const SUFFIX = ["st", "nd", "rd"];

const CROWN = frameToPaths(
  [
    "X...XX...X",
    "XX..XX..XX",
    "XXX.XX.XXX",
    "XXXXXXXXXX",
    "XRXXBXXRXX",
    "XXXXXXXXXX",
    "SSSSSSSSSS",
  ],
  { X: "#fff3b8", R: "#ff4f6d", B: "#4b86ff", S: "#c4840f" }
);

/**
 * One of the top three, as a step of the climb: a solid gold, silver or
 * bronze slab with a huge place number. Used for players and for places.
 */
export default function Slab({
  rank,
  name,
  href,
  media,
  tag,
  meta,
  score,
  unit,
  tier,
}: {
  /** Shared places repeat: 1, 1, 3. */
  rank: number;
  name: string;
  href: string;
  /** Avatar or flag. */
  media: ReactNode;
  /** "You", "Following", "Yours". */
  tag?: string;
  meta?: ReactNode;
  score: string;
  unit: string;
  /** Lets the board show one tier at a time (TierBoard). */
  tier?: string;
}) {
  const suffix = SUFFIX[rank - 1];
  return (
    <li className="lb-slab lb-player" data-medal={rank} data-tier={tier}>
      <span aria-hidden="true" className="lb-slab__num">
        {rank}
        <span>{suffix}</span>
      </span>
      <span className="lb-slab__media">
        {rank === 1 && (
          <svg
            viewBox="0 0 10 7"
            shapeRendering="crispEdges"
            aria-hidden="true"
            className="lb-crown"
          >
            {CROWN.map((path) => (
              <path key={path.color} d={path.d} fill={path.color} />
            ))}
          </svg>
        )}
        {media}
      </span>
      <div className="lb-slab__who">
        <Link href={href} className="lb-cover">
          <span className="sr-only">{`${rank}${suffix} place,`}</span> {name}
        </Link>
        {tag && <span className="lb-tag">{tag}</span>}
      </div>
      {meta && <div className="lb-slab__meta">{meta}</div>}
      <p className="lb-slab__score">
        <b>{score}</b> {unit}
      </p>
    </li>
  );
}
