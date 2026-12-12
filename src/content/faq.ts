import { TIER_THRESHOLDS, XP_PER } from "@/lib/gamification/scoring";

/**
 * Questions people (and answer engines) ask about DevTrack. Shown on the
 * landing page, emitted there as FAQPage JSON-LD, and listed in
 * /llms-full.txt, so all three always say the same thing.
 */
export const FAQ: Array<{ q: string; a: string }> = [
  {
    q: "What is DevTrack?",
    a: "DevTrack is a free, open-source dashboard that turns your GitHub activity into stats, a coding streak, XP and a rank on a global developer leaderboard. You sign in with GitHub and everything is built from your real commits, pull requests and reviews.",
  },
  {
    q: "Is there a leaderboard for GitHub developers?",
    a: "GitHub itself has no leaderboard. DevTrack ranks developers on one global board by a 0 to 1000 score built from their GitHub activity, with weekly and monthly seasons and filters by language. You can also browse the top GitHub developers by language and by country.",
  },
  {
    q: "How is the DevTrack score calculated?",
    a: "Your score runs from 0 to 1000 and blends four signals: consistency (active days and your current streak, 30%), impact (pull requests, with reviews counting half, 30%), volume (commits, 25%) and breadth (repositories you contributed to, 15%). Each signal mixes log-scaled progress toward a fixed target with your percentile among everyone on the board.",
  },
  {
    q: "What are the DevTrack tiers?",
    a: `There are six tiers: Bronze (0+), Silver (${TIER_THRESHOLDS.silver}+), Gold (${TIER_THRESHOLDS.gold}+), Platinum (${TIER_THRESHOLDS.platinum}+), Diamond (${TIER_THRESHOLDS.diamond}+) and Legend (${TIER_THRESHOLDS.legend}+). Separately, XP from your lifetime totals sets your level: ${XP_PER.commit} XP per commit, ${XP_PER.pr} per pull request and ${XP_PER.review} per review.`,
  },
  {
    q: "Can I see someone's GitHub stats without them signing up?",
    a: "Yes. Type any username into the GitHub rank checker at devtrack.live/github-rank. Every GitHub user has a page at devtrack.live/u/username built from their public activity, including where they would rank if they joined. If it's your page, you can claim it to join the leaderboard.",
  },
  {
    q: "Can DevTrack track my open-source contributions?",
    a: "Yes. DevTrack counts the commits, pull requests and code reviews you make across your repositories, open-source projects included, and turns them into a coding streak, a score and a rank. Your dashboard breaks the activity down by repository and language.",
  },
  {
    q: "How do I add a DevTrack badge to my GitHub README?",
    a: "Sign in, make your profile public and join the leaderboard, then copy the Markdown for the rank, streak or commits badge from your profile page into your README. The badges update automatically.",
  },
  {
    q: "How often do rankings update?",
    a: "Leaderboard snapshots are taken every day, which is when rank changes and tiers are recorded. Monthly boards are seasons: each one starts fresh on the first of the month.",
  },
  {
    q: "What access does DevTrack need to my GitHub account?",
    a: "Signing in uses GitHub OAuth so your private activity can count toward your own stats. New accounts get a public profile and appear on the leaderboard, showing totals only (never private repository names or code). Your profile only shows the widgets you choose, you can make it private or leave the leaderboard at any time in Settings, and you can revoke access from your GitHub settings.",
  },
  {
    q: "Is DevTrack free?",
    a: "Yes. DevTrack is free and MIT licensed, and you can self-host it.",
  },
];
