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

/** Languages as a wall of solid blocks, each as wide as its name needs. */
export function LanguageWall({
  languages,
  small,
}: {
  languages: readonly TopLanguage[];
  small?: boolean;
}) {
  return (
    <ul className="tp-wall" data-small={small || undefined}>
      {languages.map(({ slug, name }) => (
        <li key={slug}>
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
}: {
  countries: readonly TopCountry[];
  small?: boolean;
}) {
  return (
    <ul className="tp-flags" data-small={small || undefined}>
      {countries.map(({ slug, name }) => (
        <li key={slug}>
          <Link href={`/top/country/${slug}`}>
            <CountryFlag slug={slug} />
            <span>{name.replace(/^the /, "")}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
