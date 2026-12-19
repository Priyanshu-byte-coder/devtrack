/** X's limit for a post from a free account. */
export const X_LIMIT = 280;
/** X counts every link as 23 characters, whatever its length. */
export const X_LINK_LENGTH = 23;

/**
 * Length as X counts it: Latin, Devanagari and most other scripts below
 * U+1100, plus some punctuation, count 1; everything else, emoji and CJK
 * included, counts 2. Emoji made of several code points come out longer here
 * than on X, so the estimate errs on the safe side.
 */
export function xLength(text: string): number {
  let length = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    const light =
      c <= 0x10ff ||
      (c >= 0x2000 && c <= 0x200d) ||
      (c >= 0x2010 && c <= 0x201f) ||
      (c >= 0x2032 && c <= 0x2037);
    length += light ? 1 : 2;
  }
  return length;
}

/**
 * The post text, shortened until it fits beside the link X adds after it.
 * Lines go from the bottom of the middle up, so the opening line and the
 * closing question stay; as a last resort the text is cut with "…".
 */
export function fitXText(text: string, limit = X_LIMIT): string {
  const budget = limit - X_LINK_LENGTH - 1;
  const lines = text.split("\n");
  const fits = () => xLength(lines.join("\n").trim()) <= budget;

  for (let i = lines.length - 2; i > 0 && !fits(); i--) {
    if (lines[i].trim() !== "") lines.splice(i, 1);
  }
  let result = lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (xLength(result) <= budget) return result;

  const chars = [...result];
  while (chars.length > 0 && xLength(chars.join("") + "…") > budget) {
    chars.pop();
  }
  result = chars.join("").trimEnd() + "…";
  return result;
}
