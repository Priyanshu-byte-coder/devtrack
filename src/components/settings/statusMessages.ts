export function getStatusMessage(
  success: string | null,
  error: string | null
): { kind: "success" | "error"; message: string } | null {
  if (success === "account_linked") {
    return {
      kind: "success",
      message: "Account linked successfully",
    };
  }

  if (!error) {
    return null;
  }

  if (error === "already_linked") {
    return {
      kind: "error",
      message: "This account is already linked",
    };
  }

  if (error === "cannot_link_primary_account") {
    return {
      kind: "error",
      message: "You cannot link your primary account",
    };
  }

  if (error === "invalid_state") {
    return {
      kind: "error",
      message: "Link failed: invalid state. Please try again.",
    };
  }

  if (error === "oauth_cancelled") {
    return {
      kind: "error",
      message: "Account linking was cancelled",
    };
  }

  if (error === "rate_limited") {
    return {
      kind: "error",
      message:
        "GitHub API rate limit reached. Please try again in a few minutes.",
    };
  }

  if (error === "token_exchange_failed") {
    return {
      kind: "error",
      message: "GitHub authorization failed. Please try again.",
    };
  }

  if (error === "github_profile_failed") {
    return {
      kind: "error",
      message: "Could not fetch GitHub profile. Please try again.",
    };
  }

  if (error === "user_not_found") {
    return {
      kind: "error",
      message: "User not found. Please sign in again.",
    };
  }

  if (error === "insert_failed") {
    return {
      kind: "error",
      message: "Failed to save account. Please try again.",
    };
  }

  return {
    kind: "error",
    message: "Account linking failed. Please try again.",
  };
}
