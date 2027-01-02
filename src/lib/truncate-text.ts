const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Truncate text to a maximum number of characters, appending an ellipsis when
 * something was cut.
 *
 * The budget is counted in code points, but cuts fall on grapheme boundaries
 * so combining marks and joined emoji stay with the rest of their character.
 */
export function truncateWithEllipsis(
  text: string,
  maxLength: number,
  ellipsis = "..."
): string {
  if (Array.from(text).length <= maxLength) return text;

  const budget = Math.max(0, maxLength - Array.from(ellipsis).length);
  let used = 0;
  let end = 0;
  for (const { segment, index } of graphemes.segment(text)) {
    used += Array.from(segment).length;
    if (used > budget) break;
    end = index + segment.length;
  }
  return `${text.slice(0, end).trimEnd()}${ellipsis}`;
}
