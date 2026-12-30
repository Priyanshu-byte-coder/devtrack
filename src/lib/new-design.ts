/**
 * Pages already moved to the new arcade design (styles: src/app/new-design.css).
 * The shared header and footer switch their look on these; every other page
 * keeps the old one until its turn.
 */
export function isNewDesignPath(pathname: string): boolean {
  return pathname === "/" || pathname.startsWith("/leaderboard");
}
