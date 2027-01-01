/** A language's colour made bright enough to glow, and to read on black. */
export function vivid(hex: string): string {
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255
  );
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h =
    d === 0
      ? 0
      : max === r
        ? ((g - b) / d + 6) % 6
        : max === g
          ? (b - r) / d + 2
          : (r - g) / d + 4;
  const saturation = s < 0.12 ? s : Math.max(s, 0.85);
  const lightness = Math.min(0.72, Math.max(l, 0.62));
  return `hsl(${Math.round(h * 60)}, ${Math.round(saturation * 100)}%, ${Math.round(lightness * 100)}%)`;
}
