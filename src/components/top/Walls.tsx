import type { CSSProperties } from "react";
import Link from "@/components/Link";
import { frameToPaths } from "@/components/buddy/sprites";
import { CountryFlag, LanguageIcon } from "@/components/pixel/TopIcons";
import { LANGUAGE_LOOKS } from "@/components/top/glyphs";
import type { TopCountry, TopLanguage } from "@/lib/top-developers";
import "./top.css";

/** The language's piece of syntax, in the ink of whatever it's on. */
function Syntax({ slug }: { slug: TopLanguage["slug"] }) {
  const { glyph } = LANGUAGE_LOOKS[slug];
  return (
    <svg
      viewBox={`0 0 ${glyph[0].length} ${glyph.length}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="tp-syntax"
    >
      {frameToPaths(glyph, { "#": "currentColor" }).map((path) => (
        <path key={path.color} d={path.d} fill={path.color} />
      ))}
    </svg>
  );
}

/** Columns of the wall that fills a screen. */
const COLUMNS = 60;

/** How many of them each block of a row gets, by what its name needs. */
function shares(names: string[], perRow: number) {
  return names.flatMap((_, start) => {
    if (start % perRow) return [];
    // A logo and its margins take about six letters.
    const needs = names.slice(start, start + perRow).map((n) => n.length + 6);
    const all = needs.reduce((sum, need) => sum + need, 0);
    let used = 0;
    let given = 0;
    return needs.map((need) => {
      used += need;
      const share = Math.round((used / all) * COLUMNS) - given;
      given += share;
      return share;
    });
  });
}

/** Languages as a wall of solid blocks, each as wide as its name needs. */
export function LanguageWall({
  languages,
  small,
  fill,
}: {
  languages: readonly TopLanguage[];
  small?: boolean;
  /** As tall as there's room for (PickScreen). */
  fill?: boolean;
}) {
  const names = languages.map(({ name }) => name);
  const pairs = shares(names, 2);
  const fours = shares(names, 4);
  return (
    <ul
      className="tp-wall"
      data-small={small || undefined}
      data-fill={fill || undefined}
    >
      {languages.map(({ slug, name }, i) => (
        <li
          key={slug}
          style={
            fill
              ? ({ "--two": pairs[i], "--four": fours[i] } as CSSProperties)
              : undefined
          }
        >
          <Link
            href={`/top/${slug}`}
            style={{ "--c": LANGUAGE_LOOKS[slug].color } as CSSProperties}
          >
            <span className="tp-logo">
              <LanguageIcon slug={slug} />
            </span>
            {name}
            <Syntax slug={slug} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Countries as a wall of flags, edge to edge. */
export function FlagWall({
  countries,
  small,
  fill,
}: {
  countries: readonly TopCountry[];
  small?: boolean;
  /** As tall as there's room for (PickScreen). */
  fill?: boolean;
}) {
  return (
    <ul
      className="tp-flags"
      data-small={small || undefined}
      data-fill={fill || undefined}
    >
      {countries.map(({ slug, name }) => (
        <li key={slug}>
          <Link href={`/top/country/${slug}`}>
            <CountryFlag slug={slug} stretch={fill} />
            <span>{name.replace(/^the /, "")}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
