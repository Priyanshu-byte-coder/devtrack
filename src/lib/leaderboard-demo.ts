/**
 * A fuller fixture board for local demos of the place boards: about fifty
 * players, most of them in Gujarat, at real colleges, with stats spread
 * across every tier. Only used with PLAYWRIGHT_TEST=true and
 * LEADERBOARD_DEMO=true, so e2e runs keep their five-player board.
 *
 * Every username has an underscore, which GitHub doesn't allow, so none of
 * them is a real account. Avatars are drawn here, with nothing fetched.
 */
import type { LeaderboardLanguage } from "@/lib/leaderboard-languages";

export const isLeaderboardDemo = () =>
  process.env.PLAYWRIGHT_TEST === "true" &&
  process.env.LEADERBOARD_DEMO === "true";

export interface DemoPlayer {
  login: string;
  country: string;
  region: string | null;
  city: string | null;
  college: string | null;
  /** DevTrack score v2, 0 to 1000. */
  score: number;
  /** Current streak in days. */
  streak: number;
  languages: LeaderboardLanguage[];
}

type Row = [
  login: string,
  city: string,
  college: string | null,
  score: number,
  streak: number,
  languages: LeaderboardLanguage[],
];

/** City → country and state. */
const CITIES: Record<string, [country: string, region: string]> = {
  Ahmedabad: ["IN", "Gujarat"],
  Gandhinagar: ["IN", "Gujarat"],
  Surat: ["IN", "Gujarat"],
  Vadodara: ["IN", "Gujarat"],
  Rajkot: ["IN", "Gujarat"],
  Anand: ["IN", "Gujarat"],
  Nadiad: ["IN", "Gujarat"],
  Mumbai: ["IN", "Maharashtra"],
  Pune: ["IN", "Maharashtra"],
  Bengaluru: ["IN", "Karnataka"],
  Hyderabad: ["IN", "Telangana"],
  "New Delhi": ["IN", "Delhi"],
  Chennai: ["IN", "Tamil Nadu"],
  Kolkata: ["IN", "West Bengal"],
  Jaipur: ["IN", "Rajasthan"],
  Indore: ["IN", "Madhya Pradesh"],
  "San Francisco": ["US", "California"],
  Berlin: ["DE", "Berlin"],
  Singapore: ["SG", "Singapore"],
  Dubai: ["AE", "Dubai"],
  London: ["GB", "England"],
};

const ROWS: Row[] = [
  // Ahmedabad
  [
    "aarav_patel",
    "Ahmedabad",
    "Nirma University",
    968,
    61,
    ["typescript", "go"],
  ],
  [
    "diya_shah",
    "Ahmedabad",
    "Ahmedabad University",
    902,
    54,
    ["python", "typescript"],
  ],
  [
    "het_mehta",
    "Ahmedabad",
    "L.D. College of Engineering",
    871,
    47,
    ["java", "kotlin"],
  ],
  [
    "krisha_desai",
    "Ahmedabad",
    "Nirma University",
    846,
    39,
    ["javascript", "typescript"],
  ],
  ["dhruv_joshi", "Ahmedabad", "LJ University", 788, 33, ["python"]],
  [
    "jinal_trivedi",
    "Ahmedabad",
    "Silver Oak University",
    744,
    41,
    ["dart", "kotlin"],
  ],
  [
    "parth_rana",
    "Ahmedabad",
    "Vishwakarma Government Engineering College",
    701,
    28,
    ["c++", "python"],
  ],
  [
    "nisha_parmar",
    "Ahmedabad",
    "Gujarat University",
    655,
    22,
    ["javascript", "php"],
  ],
  ["yash_thakkar", "Ahmedabad", "Indus University", 612, 19, ["typescript"]],
  [
    "riya_soni",
    "Ahmedabad",
    "GLS University",
    574,
    25,
    ["python", "javascript"],
  ],
  [
    "meet_panchal",
    "Ahmedabad",
    "L.D. College of Engineering",
    533,
    16,
    ["c", "c++"],
  ],
  ["khushi_bhatt", "Ahmedabad", "CEPT University", 488, 14, ["javascript"]],
  ["harsh_chauhan", "Ahmedabad", "Adani University", 451, 12, ["java"]],
  ["vrunda_modi", "Ahmedabad", "Nirma University", 409, 18, ["python", "go"]],
  ["tirth_prajapati", "Ahmedabad", "Silver Oak University", 372, 9, ["php"]],
  ["dev_vaghela", "Ahmedabad", "LJ University", 318, 11, ["javascript"]],
  ["ishita_raval", "Ahmedabad", "Ahmedabad University", 266, 7, ["swift"]],
  [
    "jay_solanki",
    "Ahmedabad",
    "Gujarat Technological University",
    214,
    6,
    ["c#"],
  ],
  ["mansi_dave", "Ahmedabad", "Indus University", 158, 4, ["python"]],
  ["kavya_jani", "Ahmedabad", null, 121, 3, ["shell"]],
  // Gandhinagar
  [
    "ananya_iyer",
    "Gandhinagar",
    "IIT Gandhinagar",
    954,
    58,
    ["rust", "python"],
  ],
  [
    "rohan_kapadia",
    "Gandhinagar",
    "Dhirubhai Ambani University",
    893,
    44,
    ["c++", "go"],
  ],
  [
    "sneha_patel",
    "Gandhinagar",
    "Pandit Deendayal Energy University",
    812,
    36,
    ["python"],
  ],
  [
    "vivek_chaudhary",
    "Gandhinagar",
    "IIT Gandhinagar",
    690,
    24,
    ["typescript", "rust"],
  ],
  [
    "pooja_rathod",
    "Gandhinagar",
    "Karnavati University",
    342,
    10,
    ["javascript"],
  ],
  // Surat
  ["smit_kansara", "Surat", "SVNIT Surat", 865, 40, ["go", "typescript"]],
  ["bhavya_gandhi", "Surat", "SVNIT Surat", 721, 27, ["java"]],
  [
    "urvi_naik",
    "Surat",
    "Sarvajanik College of Engineering and Technology",
    437,
    13,
    ["python"],
  ],
  ["kunal_zaveri", "Surat", "Auro University", 199, 5, ["php"]],
  // Vadodara
  [
    "aditya_pandya",
    "Vadodara",
    "The Maharaja Sayajirao University of Baroda",
    804,
    35,
    ["c#", "typescript"],
  ],
  ["shreya_amin", "Vadodara", "Parul University", 590, 21, ["kotlin"]],
  ["nirav_patel", "Vadodara", "Parul University", 395, 8, ["javascript"]],
  [
    "tanvi_shukla",
    "Vadodara",
    "The Maharaja Sayajirao University of Baroda",
    247,
    6,
    ["python"],
  ],
  // Rajkot, Anand, Nadiad
  [
    "karan_dodiya",
    "Rajkot",
    "Marwadi University",
    760,
    30,
    ["dart", "javascript"],
  ],
  ["palak_kotecha", "Rajkot", "Atmiya University", 463, 15, ["python"]],
  ["raj_vekariya", "Rajkot", "Marwadi University", 285, 7, ["java"]],
  ["foram_patel", "Anand", "CHARUSAT", 678, 26, ["python", "c++"]],
  [
    "mihir_upadhyay",
    "Anand",
    "Birla Vishvakarma Mahavidyalaya",
    512,
    17,
    ["c"],
  ],
  [
    "jeet_brahmbhatt",
    "Nadiad",
    "Dharmsinh Desai University",
    549,
    20,
    ["typescript"],
  ],
  // Elsewhere in India
  [
    "arjun_nair",
    "Bengaluru",
    "RV College of Engineering",
    935,
    52,
    ["go", "rust"],
  ],
  ["aditi_rao", "Hyderabad", "IIIT Hyderabad", 918, 49, ["c++", "python"]],
  ["ishaan_sharma", "Mumbai", "IIT Bombay", 887, 45, ["python", "typescript"]],
  [
    "sakshi_kulkarni",
    "Pune",
    "COEP Technological University",
    840,
    37,
    ["java", "kotlin"],
  ],
  [
    "rahul_verma",
    "New Delhi",
    "Delhi Technological University",
    763,
    31,
    ["javascript"],
  ],
  ["sourav_das", "Kolkata", "Jadavpur University", 705, 29, ["c++"]],
  ["aman_gupta", "Indore", "IIT Indore", 668, 23, ["rust"]],
  ["priya_menon", "Chennai", "Anna University", 620, 20, ["python"]],
  ["neha_jain", "Jaipur", "Manipal University Jaipur", 430, 12, ["javascript"]],
  // Abroad
  ["maya_desai", "San Francisco", null, 822, 34, ["typescript", "go"]],
  [
    "wei_tan",
    "Singapore",
    "National University of Singapore",
    779,
    32,
    ["python"],
  ],
  [
    "lukas_becker",
    "Berlin",
    "Technische Universität Berlin",
    640,
    21,
    ["rust", "go"],
  ],
  ["emily_clarke", "London", "University College London", 507, 15, ["ruby"]],
  ["omar_haddad", "Dubai", null, 355, 9, ["swift"]],
];

export const DEMO_PLAYERS: DemoPlayer[] = ROWS.map(
  ([login, city, college, score, streak, languages]) => {
    const [country, region] = CITIES[city];
    return { login, country, region, city, college, score, streak, languages };
  }
);

/** A small, stable hash, so every demo stat is the same on every run. */
export function demoHash(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Commits and PRs for a period, roughly in line with the score. */
export function demoStats(
  player: DemoPlayer,
  period: "all" | "month" | "week"
): { commits: number; prs: number } {
  const h = demoHash(player.login);
  // 0.75 to 1.35: some players commit more for their score than others.
  const pace = 0.75 + (h % 61) / 100;
  // A few work in big commits and open many PRs; most open a PR every
  // eight to sixteen commits.
  const perPr = 8 + ((h >>> 8) % 9);
  const all = Math.round(player.score * 1.4 * pace + (h % 37));
  const commits =
    period === "all"
      ? all
      : period === "month"
        ? Math.round(all / (6.5 + ((h >>> 4) % 3)))
        : Math.round(all / (26 + ((h >>> 6) % 10)));
  return { commits, prs: Math.max(0, Math.round(commits / perPr)) };
}

/** Last snapshot's overall rank, for the ▲/▼ markers; some players are new. */
export function demoBaseline(
  currentRank: number,
  login: string
): number | null {
  const h = demoHash(`${login}:baseline`);
  if (h % 11 === 0) return null;
  const shift = (h % 9) - 4;
  return Math.max(1, currentRank + shift);
}

const PALETTES = [
  ["#60a5fa", "#1e3a8a"],
  ["#f472b6", "#831843"],
  ["#34d399", "#064e3b"],
  ["#fbbf24", "#78350f"],
  ["#a78bfa", "#4c1d95"],
  ["#f87171", "#7f1d1d"],
  ["#22d3ee", "#164e63"],
  ["#a3e635", "#365314"],
];

/**
 * A 5×5 mirrored pixel avatar, like GitHub's identicons, as a data URL:
 * nothing is fetched, and no real account's picture is shown.
 */
export function demoAvatar(login: string): string {
  const h = demoHash(login);
  const [fg, bg] = PALETTES[h % PALETTES.length];
  const cells: string[] = [];
  for (let y = 0; y < 5; y += 1) {
    for (let x = 0; x < 3; x += 1) {
      if (!((h >>> (y * 3 + x + 3)) & 1)) continue;
      cells.push(`<rect x="${x + 1}" y="${y + 1}" width="1" height="1"/>`);
      if (x < 2) {
        cells.push(`<rect x="${5 - x}" y="${y + 1}" width="1" height="1"/>`);
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 7 7" shape-rendering="crispEdges"><rect width="7" height="7" fill="${bg}"/><g fill="${fg}">${cells.join("")}</g></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

type DemoPlace = {
  country: string | null;
  region: string | null;
  city: string | null;
  college: string | null;
};

type DemoStore = {
  places: Map<string, DemoPlace>;
  settings: Map<string, Record<string, unknown>>;
};

/**
 * What players change in a local demo: places saved in settings, and other
 * settings. Kept in memory on globalThis, so route handlers and pages share
 * it, and lost when the dev server stops.
 */
function demoStore(): DemoStore {
  const holder = globalThis as typeof globalThis & {
    __devtrackLeaderboardDemo?: DemoStore;
  };
  holder.__devtrackLeaderboardDemo ??= {
    places: new Map(),
    settings: new Map(),
  };
  return holder.__devtrackLeaderboardDemo;
}

/** A place saved in this demo session, or undefined when none was saved. */
export function demoSavedPlace(login: string): DemoPlace | undefined {
  return demoStore().places.get(login.toLowerCase());
}

export function saveDemoPlace(login: string, place: DemoPlace): void {
  demoStore().places.set(login.toLowerCase(), place);
}

/** Every place saved in this demo session, by lowercase login. */
export function demoSavedPlaces(): ReadonlyMap<string, DemoPlace> {
  return demoStore().places;
}

/** The settings page's data for a demo player, with any saved changes. */
export function demoSettings(login: string): Record<string, unknown> {
  return {
    id: `demo-${login.toLowerCase()}`,
    github_login: login,
    bio: "",
    is_public: true,
    public_since: "2026-01-01T00:00:00.000Z",
    show_weekly_goals: false,
    leaderboard_opt_in: true,
    weekly_digest_opt_in: false,
    pinned_repos: [],
    has_wakatime_key: false,
    discord_webhook_url: null,
    timezone: "Asia/Kolkata",
    webhook_url: null,
    discord_muted_until: null,
    public_widgets: ["streak", "contributions", "opensource"],
    preferred_locale: "en",
    seen_onboarding: true,
    ...demoStore().settings.get(login.toLowerCase()),
  };
}

export function saveDemoSettings(
  login: string,
  changes: Record<string, unknown>
): Record<string, unknown> {
  const key = login.toLowerCase();
  const store = demoStore().settings;
  store.set(key, { ...store.get(key), ...changes });
  return demoSettings(login);
}
