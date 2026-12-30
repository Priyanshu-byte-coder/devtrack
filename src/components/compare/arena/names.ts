import { duelPath } from "@/lib/duel";
import { parseGitHubLookup } from "@/lib/parse-github-lookup";

/** Where two typed names lead: to their duel, or to what is wrong with them. */
export function readNames(
  left: string,
  right: string
): { path: string; error?: undefined } | { path?: undefined; error: string } {
  const a = parseGitHubLookup(left);
  const b = parseGitHubLookup(right);
  if (!a || !b)
    return {
      error: "Enter a GitHub username or profile link for each player.",
    };
  if (a.toLowerCase() === b.toLowerCase())
    return { error: "Pick two different developers." };
  return { path: duelPath(a, b) };
}
