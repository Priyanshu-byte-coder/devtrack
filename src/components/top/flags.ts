import { FLAG_ICONS } from "@/components/pixel/top-icons";
import type { TopCountry } from "@/lib/top-developers";

const channels = (hex: string) =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

/** WCAG relative luminance. */
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The flag's own colour, lit enough to carry black text on a dark page. */
function lit(hex: string) {
  let rgb = channels(hex);
  const top = Math.max(...rgb);
  rgb = rgb.map((c) => 0.14 + (c / top) * 0.84);
  while (luminance(rgb) < 0.24) rgb = rgb.map((c) => c + (1 - c) * 0.08);
  return `#${rgb
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
}

/** A country's flag colours, brightened; the first is never white or black. */
export function flagColors(slug: TopCountry["slug"]): string[] {
  const colors = [...new Set(Object.values<string>(FLAG_ICONS[slug].palette))]
    .filter((hex) => luminance(channels(hex)) > 0.004)
    .map(lit);
  const isWhite = (hex: string) => luminance(channels(hex)) > 0.8;
  return [
    ...colors.filter((hex) => !isWhite(hex)),
    ...colors.filter(isWhite),
  ].slice(0, 3);
}
