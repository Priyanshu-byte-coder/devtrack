/**
 * Copy for the public Year in Code page (/wrapped for signed-out visitors and
 * crawlers). People search for "GitHub Wrapped", mostly in December and
 * January, so the page answers that query and shows what the recap holds.
 * Everything here describes WrappedExperience as built: keep them in step.
 */

/**
 * The year the page features. November and December promote the year that is
 * ending; the rest of the year promotes the last full year, which is what
 * people searching in January mean.
 */
export function recapYear(now = new Date()): number {
  const year = now.getUTCFullYear();
  return now.getUTCMonth() >= 10 ? year : year - 1;
}

export function resolveRecapYear(
  requestedYear: string | string[] | undefined,
  now = new Date()
): number {
  const rawYear = Array.isArray(requestedYear)
    ? requestedYear[0]
    : requestedYear;
  const currentYear = now.getFullYear();

  if (!rawYear || !/^\d{4}$/.test(rawYear)) return recapYear(now);

  const year = Number(rawYear);
  const earliestYear = Math.max(2008, currentYear - 8);
  return year >= earliestYear && year <= currentYear ? year : recapYear(now);
}

/** Sign in, then land on that year's recap (WrappedExperience reads ?year=). */
export function wrappedSignInHref(year: number): string {
  return `/api/auth/signin/github?callbackUrl=${encodeURIComponent(`/wrapped?year=${year}`)}`;
}

/** One entry per slide, in slide order. */
export const WRAPPED_SLIDES: Array<{ name: string; about: string }> = [
  {
    name: "Commits",
    about: "Your total commits for the year and how many days you coded.",
  },
  {
    name: "Longest streak",
    about: "Your longest run of back-to-back coding days.",
  },
  {
    name: "Best month",
    about: "The month the most of your contributions landed.",
  },
  {
    name: "Top languages",
    about: "Your three most-used languages, with their share.",
  },
  {
    name: "Pull requests",
    about: "How many of the pull requests you wrote were merged.",
  },
  {
    name: "Top repository",
    about: "The repository you committed to most, and how many commits.",
  },
  {
    name: "Coding clock",
    about: "The hour of the day you commit most often.",
  },
  {
    name: "Coding personality",
    about: "The kind of developer your year says you are.",
  },
];

export function wrappedFaq(year: number): Array<{ q: string; a: string }> {
  return [
    {
      q: "What is GitHub Wrapped?",
      a: "GitHub Wrapped is a yearly recap of your GitHub activity, in the spirit of Spotify Wrapped. DevTrack's Year in Code is a free one: sign in with GitHub and it builds your recap from your real commits, pull requests and contribution calendar.",
    },
    {
      q: `How do I see my GitHub Wrapped for ${year}?`,
      a: `Sign in to DevTrack with GitHub and open Year in Code, then pick ${year}. You get your commits, longest streak, busiest month, top languages, merged pull requests, most-contributed repository, peak coding hour and coding personality.`,
    },
    {
      q: "Which years can I look back on?",
      a: "This year and the eight before it, back to 2008 at the earliest. The current year is a year-to-date recap until December 31.",
    },
    {
      q: "Can I share my Year in Code?",
      a: "Yes. Each recap comes with a share card image and buttons to post it on X or LinkedIn.",
    },
    {
      q: "Is it free?",
      a: "Yes. Year in Code is part of DevTrack, which is free and open source. Signing in also gives you a public profile on the global GitHub leaderboard; you can make it private in Settings.",
    },
  ];
}
