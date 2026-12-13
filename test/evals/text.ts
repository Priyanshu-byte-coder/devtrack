/**
 * Models write hyphens as U+2011 (non-breaking) or U+2010 more often than
 * you'd expect: gpt-oss-120b did it in 31 of 60 AI Mentor replies, e.g.
 * "log4j\u20112048". The graders compare against ASCII "-" (repo names, quoted
 * names), so normalize first. En and em dashes are punctuation; leave them.
 */
export function asciiHyphens(text: string): string {
  return text.replace(/[\u2010\u2011]/g, "-");
}
