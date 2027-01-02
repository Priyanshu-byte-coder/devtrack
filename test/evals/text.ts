/**
 * Models write hyphens as U+2011 (non-breaking) or U+2010 more often than
 * you'd expect: gpt-oss-120b did it in 31 of 60 AI Mentor replies, e.g.
 * "log4j\u20112048". The graders compare against ASCII "-" (repo names, quoted
 * names), so normalize first. En and em dashes are punctuation; leave them.
 */
export function asciiHyphens(text: string): string {
  return text.replace(/[\u2010\u2011]/g, "-");
}

// Match entire slugs so a short name cannot split a larger number or another
// repository. Keep sentence punctuation outside the match.
const SLUG = /\.?[\w/-]+(?:\.[\w/-]+)*/g;
const REPO_PREFIX =
  /\b(?:in|on|inside|within|(?:pushed|committed|contributed|merged|commits?|PRs?|changes)\s+to|repo(?:sitory)?(?:\s+(?:is|was|named|called))?:?)\s+$/i;
const METRIC_SUFFIX =
  /^[`"”']?\s*(?:%|(?:(?:total|active|merged|open|opened|closed|reviewed|more|fewer|new|additional)\s+)*(?:commits?|PRs?|pull\s+requests?|issues?|reviews?|days?|weeks?|hours?|times?|repositories|repos|contributions?|changes?|percent)\b)/i;

/** Only hide ambiguous names when the surrounding prose identifies a repo. */
export function withoutRepoReferences(
  text: string,
  names: readonly string[]
): string {
  if (!names.length) return text;
  return text.replace(SLUG, (token, offset: number) => {
    if (!names.includes(token)) return token;
    const before = text.slice(0, offset);
    const after = text.slice(offset + token.length);
    if (token.includes("/")) return " ";
    if (/\d,$/.test(before) || /^,\d/.test(after)) return token;
    // Slugs like log4j-2048 are distinctive, but a streak can look like one.
    if (/^\d+-?(?:day|week|hour|commit|PR)s?$/i.test(token)) return token;
    if (/\d/.test(token) && /[a-z_]/i.test(token)) return " ";
    if (METRIC_SUFFIX.test(after)) return token;
    const quoted = /[`"“']$/.test(before) && /^[`"”']/.test(after);
    return quoted ||
      REPO_PREFIX.test(before) ||
      /^\s+repo(?:sitory)?\b/i.test(after)
      ? " "
      : token;
  });
}
