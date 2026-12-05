import { XP_PER } from "@/lib/gamification/scoring";
import type {
  Opportunity,
  QuestCandidate,
  QuestDifficulty,
  QuestFact,
  QuestSignals,
  QuestUnit,
} from "./types";

/** A backlog is scoped to one repo when that repo holds at least this share of it. */
const REPO_SCOPE_SHARE = 0.6;

const XP_BY_UNIT: Record<QuestUnit, number> = {
  commits: XP_PER.commit,
  prs: XP_PER.pr,
  open_source_prs: XP_PER.pr,
  reviews: XP_PER.review,
  issues_closed: 0,
  issues_opened: 0,
};

/** Each unit in plain English, for the prompt. */
export const UNIT_WORDING: Record<QuestUnit, string> = {
  commits: "commits",
  prs: "merged PRs",
  reviews: "PR reviews",
  issues_closed: "assigned issues closed",
  issues_opened: "issues opened",
  open_source_prs: "PRs merged into other people's repos",
};

/** Weekly average from a 28-day count. */
function weekly(count: number): number {
  return count / 4;
}

export function questDifficulty(
  target: number,
  weeklyAvg: number
): QuestDifficulty {
  if (weeklyAvg >= target) return "easy";
  if (target <= Math.ceil(weeklyAvg * 1.5) + 1) return "normal";
  return "stretch";
}

function scope(backlog: Opportunity): { repo: string | null; cap: number } {
  if (
    backlog.topRepo &&
    backlog.count > 0 &&
    backlog.topRepoCount / backlog.count >= REPO_SCOPE_SHARE
  ) {
    return { repo: backlog.topRepo, cap: backlog.topRepoCount };
  }
  return { repo: null, cap: backlog.count };
}

function recent(unit: QuestUnit, signals: QuestSignals): QuestFact {
  return { kind: "recent", unit, count: signals.baseline[unit] };
}

function waiting(
  what: "reviews" | "assigned" | "ownPrs" | "ossPrs",
  backlog: Opportunity,
  repo: string | null
): QuestFact {
  return repo
    ? {
        kind: "waiting",
        what,
        count: backlog.count,
        repo,
        repoCount: backlog.topRepoCount,
      }
    : { kind: "waiting", what, count: backlog.count };
}

function candidate(
  id: QuestCandidate["id"],
  unit: QuestUnit,
  target: number,
  repo: string | null,
  difficulty: QuestDifficulty,
  facts: QuestFact[]
): QuestCandidate {
  return {
    id,
    unit,
    target,
    repo,
    difficulty,
    xp: target * XP_BY_UNIT[unit],
    facts,
  };
}

/**
 * Every quest the player could realistically clear this week, from their own
 * numbers. Targets sit a little above their weekly average and never above
 * what's actually open. Pure: the model only ever chooses from this list.
 */
export function buildCandidates(signals: QuestSignals): QuestCandidate[] {
  const { baseline } = signals;
  const avg = (unit: QuestUnit) => weekly(baseline[unit]);
  const out: QuestCandidate[] = [];

  if (signals.reviewsWaiting.count > 0) {
    const { repo, cap } = scope(signals.reviewsWaiting);
    const target = Math.min(
      cap,
      Math.max(1, Math.ceil(avg("reviews")) + 1),
      10
    );
    out.push(
      candidate(
        "review-queue",
        "reviews",
        target,
        repo,
        questDifficulty(target, avg("reviews")),
        [
          waiting("reviews", signals.reviewsWaiting, repo),
          recent("reviews", signals),
        ]
      )
    );
  } else if (baseline.reviews === 0) {
    out.push(
      candidate("first-review", "reviews", 1, null, "stretch", [
        recent("reviews", signals),
      ])
    );
  }

  if (signals.ownOpenPRs.count > 0) {
    const { repo, cap } = scope(signals.ownOpenPRs);
    const target = Math.min(cap, Math.max(1, Math.ceil(avg("prs"))), 5);
    out.push(
      candidate(
        "land-pr",
        "prs",
        target,
        repo,
        questDifficulty(target, avg("prs")),
        [waiting("ownPrs", signals.ownOpenPRs, repo), recent("prs", signals)]
      )
    );
  }

  if (signals.assignedOpen.count > 0) {
    const { repo, cap } = scope(signals.assignedOpen);
    const target = Math.min(
      cap,
      Math.max(1, Math.ceil(avg("issues_closed")) + 1),
      10
    );
    out.push(
      candidate(
        "close-assigned",
        "issues_closed",
        target,
        repo,
        questDifficulty(target, avg("issues_closed")),
        [
          waiting("assigned", signals.assignedOpen, repo),
          recent("issues_closed", signals),
        ]
      )
    );
  }

  if (signals.ossOpenPRs.count > 0 || baseline.open_source_prs > 0) {
    // With nothing open, a merge this week means opening one first: keep it to 1.
    const open = signals.ossOpenPRs.count;
    const target =
      open > 0
        ? Math.min(open, Math.max(1, Math.ceil(avg("open_source_prs"))), 5)
        : 1;
    const facts: QuestFact[] = [recent("open_source_prs", signals)];
    if (signals.ossOpenPRs.count > 0)
      facts.unshift(waiting("ossPrs", signals.ossOpenPRs, null));
    out.push(
      candidate(
        "oss-merge",
        "open_source_prs",
        target,
        null,
        questDifficulty(target, avg("open_source_prs")),
        facts
      )
    );
  }

  if (avg("commits") >= 1) {
    const target = Math.min(
      Math.max(Math.ceil(avg("commits") * 1.15), 3),
      Math.max(3, Math.floor(avg("commits") * 2) + 2),
      200
    );
    out.push(
      candidate(
        "steady-commits",
        "commits",
        target,
        null,
        questDifficulty(target, avg("commits")),
        [recent("commits", signals)]
      )
    );
  } else {
    out.push(
      candidate("warm-up", "commits", 1, null, "easy", [
        recent("commits", signals),
      ])
    );
  }

  out.push(
    candidate("report-issue", "issues_opened", 1, null, "stretch", [
      recent("issues_opened", signals),
    ])
  );

  return out;
}

/** Facts as plain English for the prompt; every number the model may quote is in here. */
export function describeFact(fact: QuestFact): string {
  if (fact.kind === "recent") {
    return `${fact.count} ${UNIT_WORDING[fact.unit]} in the last 4 weeks`;
  }
  const label = {
    reviews: "open PRs waiting for their review",
    assigned: "open issues assigned to them",
    ownPrs: "open PRs in their own repos",
    ossPrs: "open PRs in other people's repos",
  }[fact.what];
  const where = fact.repo ? ` (${fact.repoCount} in ${fact.repo})` : "";
  return `${fact.count} ${label}${where}`;
}
