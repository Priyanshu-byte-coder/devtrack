export interface ParsedAccountParam {
  /** Underlying GitHub account ID when targeting a specific or org-scoped account. */
  accountId: string | null;
  /** GitHub organization login when `accountId` came from `org:<githubId>:<orgLogin>`. */
  orgName: string | null;
  /** True when the request targets the aggregated multi-account `"combined"` view. */
  isCombined: boolean;
}

const UNSAFE_SEGMENT_RE = /[\s/?#]/;

/**
 * Parses the dashboard switcher `accountId` query parameter emitted by `AccountToggle`.
 *
 * Returns `null` when a prefixed `org:` value is malformed (e.g. missing account ID
 * or organization login) so routes can reject it consistently with HTTP 400.
 */
export function parseAccountParam(
  raw: string | null
): ParsedAccountParam | null {
  if (!raw || raw.trim() === "") {
    return { accountId: null, orgName: null, isCombined: false };
  }

  const trimmed = raw.trim();

  if (trimmed === "combined") {
    return { accountId: null, orgName: null, isCombined: true };
  }

  if (trimmed.startsWith("org:")) {
    const parts = trimmed.split(":");
    const githubId = parts[1]?.trim() ?? "";
    const orgName = parts[2]?.trim() ?? "";

    if (
      parts.length !== 3 ||
      !githubId ||
      !orgName ||
      githubId === "combined" ||
      UNSAFE_SEGMENT_RE.test(githubId) ||
      UNSAFE_SEGMENT_RE.test(orgName)
    ) {
      return null;
    }

    return { accountId: githubId, orgName, isCombined: false };
  }

  return { accountId: raw, orgName: null, isCombined: false };
}

/** Standardized 400 response when an `org:` account selector is malformed. */
export function invalidAccountParamResponse(): Response {
  return Response.json(
    { error: "Invalid organization account ID" },
    { status: 400 }
  );
}

/** Case-insensitive owner match helper for `owner/repo` names. */
export function matchesOrgPrefix(
  repoFullName: string,
  orgName: string
): boolean {
  return repoFullName.toLowerCase().startsWith(`${orgName.toLowerCase()}/`);
}
