import {
  ICONS,
  TOKENS,
  TROPHY,
  type Palette,
} from "@/components/landing/arcade/stage/pixels";

export interface GuideLook {
  color: string;
  icon: { pal: Palette; px: string[] };
}

const [flame, pullRequest, , , face, resume, crown, share, calendar] = ICONS;
const [, , star, commit, merge, , issue] = TOKENS;
const trophy = {
  pal: { "#": "#ffbe2e", o: "#fff3b8", b: "#8a5a2b", s: "#f1f4ff" },
  px: TROPHY,
};

/** Each guide's colour and pixel picture. */
const LOOKS: Record<string, GuideLook> = {
  "github-activity-tracker": { color: "#ff6a7a", icon: calendar },
  "github-leaderboard": { color: "#ffbe2e", icon: crown },
  "github-stats-readme": { color: "#ff8ac0", icon: resume },
  "github-streak": { color: "#ff7a2b", icon: flame },
  "github-contributions-explained": { color: "#ffa257", icon: commit },
  "compare-github-profiles": { color: "#22d8ff", icon: face },
  "devtrack-score": { color: "#ffd84d", icon: trophy },
  "pull-request-checklist": { color: "#bd75ff", icon: pullRequest },
  "first-open-source-issue": { color: "#5f95ff", icon: issue },
  "code-review-for-beginners": { color: "#d9a6ff", icon: merge },
  "github-badges-on-your-website": { color: "#a5e83a", icon: share },
};

/** A new guide gets a star until it has a picture of its own. */
export const guideLook = (slug: string): GuideLook =>
  LOOKS[slug] ?? { color: "#2fe0cd", icon: star };
