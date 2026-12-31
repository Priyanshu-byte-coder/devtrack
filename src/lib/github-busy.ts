import {
  GitHubRateLimitError,
  GitHubUnavailableError,
} from "@/lib/github-rate-limit";
import { GuestProfileUnavailableError } from "@/lib/guest-profile";

/**
 * GitHub said "not now": a rate limit, or the guest-profile budget guard
 * holding back to protect the leaderboard. Pages show a short "try again"
 * state for these instead of a 500.
 */
export function isGitHubBusyError(error: unknown): boolean {
  return (
    error instanceof GitHubRateLimitError ||
    error instanceof GitHubUnavailableError ||
    error instanceof GuestProfileUnavailableError ||
    // GitHub took too long (lib/github-request).
    (error instanceof Error && error.name === "TimeoutError")
  );
}
