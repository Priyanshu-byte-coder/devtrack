import type { CSSProperties, ReactNode } from "react";
import Link from "@/components/Link";
import { chance, INK } from "./geometry";
import css from "./city.module.css";

export interface TowerItem {
  key: string;
  /** When it isn't simply the order: tied places share one. */
  rank?: number;
  name: string;
  href: string;
  value: number;
  /** Whose it is, when that matters: "You", "Following". */
  tag?: string;
  /** Paints it orange. */
  you?: boolean;
}

const fmt = new Intl.NumberFormat("en-US");
const WALLS = ["#0a6530", "#17853b", "#0f7a3d", "#0a6530", "#22a350"];
const FULL = 479;
/** The tenth tower against the first. */
const LOWEST = 0.36;
const suffix = ["st", "nd", "rd"];

function Tower({
  rank,
  seed,
  share,
  you,
}: {
  rank: number;
  /** Which wall, roof and lights it gets. */
  seed: number;
  share: number;
  you: boolean;
}) {
  const width = 100 + Math.round(chance(seed + 1, 3) * 12);
  const left = (118 - width) / 2;
  const top = Math.round(520 - FULL * share);
  const across = 5;
  const gap = width / across;
  let lit = "";
  let dark = "";
  for (let y = top + 76, floor = 0; y < 460; y += 24, floor++) {
    for (let k = 0; k < across; k++) {
      const pane = `M${(left + (k + 0.24) * gap).toFixed(1)} ${y}h11.6v13h-11.6z`;
      if (chance(seed * 5 + 5 + k, floor) < 0.68) lit += pane;
      else dark += pane;
    }
  }
  const wall = you ? "#f4511e" : WALLS[seed % WALLS.length];
  return (
    <svg aria-hidden="true" viewBox={`0 ${top - 42} 118 ${562 - top}`}>
      {seed % 3 === 0 ? (
        <>
          <path d={`M59 ${top}V${top - 32}`} stroke={INK} strokeWidth="3" />
          <circle cx="59" cy={top - 35} r="5" fill="#f4511e" />
        </>
      ) : (
        <path
          d={`M${left + 14} ${top}v-${seed % 3 === 1 ? 16 : 9}h34v18h-34z`}
          fill={seed % 3 === 1 ? INK : "#1e5fbf"}
        />
      )}
      <rect x={left} y={top} width={width} height={520 - top} fill={wall} />
      <path d={dark} fill={you ? "#c93a0e" : "#064624"} />
      <path d={lit} fill="#ffe14d" />
      <path d="M48 520v-32h22v32z" fill={INK} />
      <text
        x="59"
        y={top + 52}
        textAnchor="middle"
        fontSize="42"
        fill="#fff"
        style={{ fontFamily: "var(--head)" }}
      >
        {rank}
      </text>
    </svg>
  );
}

/** The first ten as towers, each with its name and how far behind it is. */
export default function Towers({
  title,
  caption,
  unit,
  items,
  children,
}: {
  title: string;
  caption: ReactNode;
  /** What the numbers count: "points". */
  unit: string;
  items: TowerItem[];
  children?: ReactNode;
}) {
  const ten = items.slice(0, 10);
  const first = ten[0].value;
  const last = ten[ten.length - 1].value;
  return (
    <section aria-label={title}>
      <div className={css.bar}>
        <h2 className={css.heading}>{title}</h2>
        <p>{caption}</p>
      </div>
      <ol className={css.towers} style={{ "--n": ten.length } as CSSProperties}>
        {ten.map(({ key, name, href, value, tag, you, ...item }, i) => {
          const rank = item.rank ?? i + 1;
          const gap =
            i === 0
              ? value - (ten[1]?.value ?? value)
              : ten[i - 1].value - value;
          return (
            <li key={key}>
              <Link href={href}>
                <Tower
                  rank={rank}
                  seed={i}
                  share={
                    first === last
                      ? 1
                      : LOWEST +
                        ((1 - LOWEST) * (value - last)) / (first - last)
                  }
                  you={Boolean(you)}
                />
                <span className={css.sign}>
                  <span className="sr-only">
                    {`${rank}${suffix[rank - 1] ?? "th"} place: `}
                  </span>
                  <b className={name.includes(" ") ? css.words : undefined}>
                    {name}
                  </b>
                  {tag && <span>{tag}</span>}
                  <span className={css.score}>{fmt.format(value)}</span>
                  <span className={css.soft}>
                    {i === 0
                      ? gap > 0
                        ? `leads by ${fmt.format(gap)}`
                        : unit
                      : gap > 0
                        ? `${fmt.format(gap)} behind`
                        : "level"}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      {children}
    </section>
  );
}
