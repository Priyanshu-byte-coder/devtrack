const LINK_ERRORS = [
  "already_linked",
  "cannot_link_primary_account",
  "invalid_state",
  "oauth_cancelled",
  "rate_limited",
  "token_exchange_failed",
  "github_profile_failed",
  "user_not_found",
  "insert_failed",
] as const;

export interface StatusMessage {
  kind: "success" | "error";
  /** A message in `hq.settings.link`. */
  key: "linked" | "failed" | (typeof LINK_ERRORS)[number];
}

/** How linking a GitHub account went, from the query it comes back with. */
export function getStatusMessage(
  success: string | null,
  error: string | null
): StatusMessage | null {
  if (success === "account_linked") return { kind: "success", key: "linked" };
  if (!error) return null;
  return {
    kind: "error",
    key: LINK_ERRORS.find((known) => known === error) ?? "failed",
  };
}
