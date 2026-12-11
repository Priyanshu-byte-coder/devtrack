import type { PublicProfileData } from "@/lib/public-profile-data";

export interface SummaryRank {
  rank: number;
  total: number;
  tier: string | null;
}

/** Search results cut descriptions off around 160 characters. */
const DESCRIPTION_LIMIT = 160;

const fmt = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, word: string) =>
  `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function listOf(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Plain sentences about a member's public stats, for the profile page and its
 * meta description. Before this, a profile was numbers only, which gives
 * search and answer engines nothing to read or quote.
 *
 * `profile` is the already-filtered public data: a widget the member hid is
 * missing from it, so its stat never appears here.
 */
export function profileSummary(
  profile: Partial<PublicProfileData> & { username: string },
  rank: SummaryRank | null
): string[] {
  const who = `@${profile.username}`;
  const sentences: string[] = [];

  if (rank && rank.rank > 0 && rank.total > 0) {
    const tier = rank.tier ? `, ${capitalize(rank.tier)} tier` : "";
    sentences.push(
      `${who} is #${fmt(rank.rank)} of ${fmt(rank.total)} developers on the DevTrack GitHub leaderboard${tier}.`
    );
  }

  const streak = profile.streak;
  if (streak) {
    if (streak.current > 0) {
      sentences.push(
        streak.longest > streak.current
          ? `Current coding streak: ${plural(streak.current, "day")}, best ${plural(streak.longest, "day")}.`
          : `Current coding streak: ${plural(streak.current, "day")}, a personal best.`
      );
    } else if (streak.longest > 0) {
      sentences.push(`Best coding streak: ${plural(streak.longest, "day")}.`);
    }
  }

  const contributions = profile.contributions;
  if (contributions && contributions.days > 0) {
    sentences.push(
      `${plural(contributions.total, "commit")} in the last ${contributions.days} days.`
    );
  }

  const languages = (profile.topLanguages ?? [])
    .map((l) => l.name)
    .filter(Boolean)
    .slice(0, 3);
  if (languages.length) {
    sentences.push(
      `Top ${languages.length === 1 ? "language" : "languages"}: ${listOf(languages)}.`
    );
  }

  if (typeof profile.pullRequests === "number" && profile.pullRequests > 0) {
    sentences.push(
      `${plural(profile.pullRequests, "pull request")} on GitHub.`
    );
  }

  return sentences;
}

/** As many whole summary sentences as fit in a search result snippet. */
export function profileDescription(
  sentences: string[],
  fallback: string
): string {
  let out = "";
  for (const sentence of sentences) {
    const next = out ? `${out} ${sentence}` : sentence;
    if (next.length > DESCRIPTION_LIMIT) break;
    out = next;
  }
  return out || fallback;
}
