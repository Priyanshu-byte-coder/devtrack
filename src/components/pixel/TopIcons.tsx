import { frameToPaths } from "@/components/buddy/sprites";
import { FLAG_ICONS, LANGUAGE_ICONS, type PixelGlyphData } from "./top-icons";

type LanguageSlug = keyof typeof LANGUAGE_ICONS;
type CountrySlug = keyof typeof FLAG_ICONS;

function toPaths<K extends string>(icons: Record<K, PixelGlyphData>) {
  return Object.fromEntries(
    Object.entries<PixelGlyphData>(icons).map(([slug, icon]) => [
      slug,
      frameToPaths(icon.rows, icon.palette),
    ])
  ) as Record<K, ReturnType<typeof frameToPaths>>;
}

const LANGUAGE_PATHS = toPaths(LANGUAGE_ICONS);
const FLAG_PATHS = toPaths(FLAG_ICONS);

function Glyph({
  icon,
  paths,
  scale,
  className,
  stretch,
}: {
  icon: PixelGlyphData;
  paths: ReturnType<typeof frameToPaths>;
  scale: number;
  className?: string;
  stretch?: boolean;
}) {
  const width = icon.rows[0].length;
  const height = icon.rows.length;
  return (
    <svg
      width={width * scale}
      height={height * scale}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio={stretch ? "none" : undefined}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {paths.map((path) => (
        <path key={path.color} d={path.d} fill={path.color} />
      ))}
    </svg>
  );
}

/** A language's logo in pixels. Decorative: the name sits beside it. */
export function LanguageIcon({
  slug,
  scale = 3,
  className,
}: {
  slug: LanguageSlug;
  scale?: number;
  className?: string;
}) {
  return (
    <Glyph
      icon={LANGUAGE_ICONS[slug]}
      paths={LANGUAGE_PATHS[slug]}
      scale={scale}
      className={className}
    />
  );
}

/** A country's flag in pixels, framed so white flags show on light themes. */
export function CountryFlag({
  slug,
  scale = 2,
  className = "",
  stretch,
}: {
  slug: CountrySlug;
  scale?: number;
  className?: string;
  /** Fills whatever box it's given instead of keeping its proportions. */
  stretch?: boolean;
}) {
  return (
    <Glyph
      icon={FLAG_ICONS[slug]}
      paths={FLAG_PATHS[slug]}
      scale={scale}
      className={`shadow-[0_0_0_2px_var(--border)] ${className}`}
      stretch={stretch}
    />
  );
}
