/** What GET /api/score-preview returns for a GitHub login. */
export interface ScorePreview {
  login: string;
  name: string | null;
  member: boolean;
  tier: string | null;
  level: number;
  rank: number | null;
  rankEstimated: boolean;
  players: number;
  streak: number | null;
  contributions: number | null;
  prs: number | null;
  topLanguage: string | null;
}

const ERRORS: Record<string, string> = {
  "not-found":
    "No public GitHub user by that name (or their profile is private).",
  busy: "GitHub is busy for a moment. Try again in a minute.",
  "slow-down": "Easy, speedrunner. Try again in a minute.",
  invalid: "That isn't a valid GitHub username.",
};

export const INVALID_LOGIN = ERRORS.invalid;

/** Looks a login up from the browser. Throws an Error with a readable message. */
export async function fetchScorePreview(login: string): Promise<ScorePreview> {
  let res: Response;
  let body: ScorePreview & { error?: string };
  try {
    res = await fetch(`/api/score-preview?user=${encodeURIComponent(login)}`);
    body = await res.json();
  } catch {
    throw new Error("Couldn't reach DevTrack. Try again.");
  }
  if (!res.ok || body.error) {
    throw new Error(
      ERRORS[body.error ?? ""] ?? "Something went wrong. Try again."
    );
  }
  return body;
}
