/**
 * Truncate text to a maximum number of characters, appending an ellipsis when
 * something was cut.
 *
 * Length is counted in code points rather than UTF-16 units, so a cut never
 * lands in the middle of an emoji. Slicing a surrogate pair in half leaves a
 * lone surrogate behind, which renders as the replacement character wherever
 * the text is shown or sent.
 */
export function truncateWithEllipsis(
  text: string,
  maxLength: number,
  ellipsis = "..."
): string {
  const characters = Array.from(text);
  if (characters.length <= maxLength) return text;
  const keep = Math.max(0, maxLength - ellipsis.length);
  return `${characters.slice(0, keep).join("").trimEnd()}${ellipsis}`;
}
