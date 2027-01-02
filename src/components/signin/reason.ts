/** Why someone is on the sign-in page: a key of the `auth` messages. */
export type SignInReason =
  | "reasonClaim"
  | "reasonDuel"
  | "reasonRecap"
  | "reasonPlace"
  | "reasonBoard"
  | "reasonReadme"
  | "signInSubtitle";

const PLACE_PARAMS = ["country", "region", "city", "college", "scope"];

/** Read from where they go next, a path safeCallbackPath has checked. */
export function signInReason(returnTo: string): SignInReason {
  const { pathname, searchParams, hash } = new URL(
    returnTo,
    "http://localhost"
  );
  if (pathname === "/claim") return "reasonClaim";
  if (/^\/compare(\/|$)/.test(pathname)) return "reasonDuel";
  if (pathname === "/wrapped") return "reasonRecap";
  if (pathname === "/guides/github-stats-readme") return "reasonReadme";
  if (
    pathname === "/leaderboard/places" ||
    hash === "#settings-leaderboard" ||
    (pathname === "/leaderboard" &&
      PLACE_PARAMS.some((name) => searchParams.has(name)))
  )
    return "reasonPlace";
  if (pathname === "/leaderboard") return "reasonBoard";
  return "signInSubtitle";
}
