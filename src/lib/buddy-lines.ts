/**
 * What Bit, the mascot, says on each page. Pure data and lookup, so the copy
 * is easy to edit and to test. He says each line once and it disappears by
 * itself, so keep them under 60 characters.
 *
 * `{name}` is replaced with the signed-in player's GitHub login, or
 * "player" when nobody is signed in.
 */

export interface BuddyScript {
  /** What the page is about, for screen readers. */
  stage: string;
  lines: string[];
  /** Said unprompted, once per session, a few seconds after arriving. */
  greeting?: string;
}

const DEFAULT_SCRIPT: BuddyScript = {
  stage: "DevTrack",
  lines: [
    "Every commit is XP. Go get some.",
    "Lost? The leaderboard is that way.",
  ],
};

/** Longest prefix wins, so "/dashboard/goals" beats "/dashboard". */
const SCRIPTS: Array<[prefix: string, script: BuddyScript]> = [
  [
    "/leaderboard",
    {
      stage: "Hi-score table",
      greeting: "Checking your rank again, {name}?",
      lines: [
        "That gap above you? Totally normal. Totally.",
        "Refreshing doesn't raise your rank. I checked. Twice.",
        "Someone below you is catching up, {name}.",
        "Everyone here started at zero.",
        "You need commits, not me.",
      ],
    },
  ],
  [
    "/compare",
    {
      stage: "Duel arena",
      lines: [
        "Two devs enter. One gets bragging rights.",
        "Loser buys coffee.",
        "Pick someone just above you. Then pass them.",
      ],
    },
  ],
  [
    "/guides",
    {
      stage: "Strategy guide",
      lines: [
        "No cheat codes in here. I looked.",
        "In a hurry? Quick answers are at the end.",
      ],
    },
  ],
  [
    "/top",
    {
      stage: "Hall of legends",
      lines: ["Study their moves.", "Click a legend. Then duel them. Bold."],
    },
  ],
  [
    "/u/",
    {
      stage: "Player card",
      lines: [
        "Tier, level, streak. The whole build.",
        "Think you can beat this one? Duel them.",
      ],
    },
  ],
  [
    "/claim",
    {
      stage: "Character select",
      lines: ["One click with GitHub and you're in."],
    },
  ],
  [
    "/sponsor",
    {
      stage: "Bonus room",
      lines: [
        "Sponsors keep my cap clean.",
        "I'd guard your logo with my life.",
      ],
    },
  ],
  [
    "/dashboard/activity",
    {
      stage: "Activity",
      lines: [
        "My best hour is 3 AM. Send help.",
        "Resting? A streak freeze has your back.",
      ],
    },
  ],
  [
    "/dashboard/pull-requests",
    {
      stage: "Pull requests",
      lines: [
        "Small PRs merge faster. Just saying.",
        "Reviews count too. Support class!",
      ],
    },
  ],
  [
    "/dashboard/repositories",
    {
      stage: "Repositories",
      lines: ["Pin your best repos in Settings. Show off."],
    },
  ],
  [
    "/dashboard/goals",
    {
      stage: "Quest log",
      lines: [
        "Pick a quest. Then grind.",
        "Goals track themselves. You just commit.",
      ],
    },
  ],
  [
    "/dashboard/settings",
    {
      stage: "Options",
      lines: ["Flip the leaderboard switch. Get on the board."],
    },
  ],
  [
    "/dashboard",
    {
      stage: "HQ",
      lines: [
        "Welcome back, {name}.",
        "Your season rank won't raise itself.",
        "Keep that streak alive. I'm watching.",
      ],
    },
  ],
  [
    "/",
    {
      stage: "Title screen",
      lines: ["Type a GitHub username. See the score."],
    },
  ],
];

export function scriptFor(pathname: string): BuddyScript {
  let best: BuddyScript | null = null;
  let bestLength = -1;
  for (const [prefix, script] of SCRIPTS) {
    const matches =
      prefix === "/"
        ? pathname === "/"
        : pathname === prefix ||
          pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`);
    if (matches && prefix.length > bestLength) {
      best = script;
      bestLength = prefix.length;
    }
  }
  return best ?? DEFAULT_SCRIPT;
}

export function fillLine(line: string, login: string | null | undefined) {
  return line.replaceAll("{name}", login ? `@${login}` : "player");
}
