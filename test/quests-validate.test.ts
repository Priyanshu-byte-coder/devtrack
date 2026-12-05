import { describe, expect, it } from "vitest";
import { validateQuestCopy } from "@/lib/quests/validate";
import type { QuestCandidate } from "@/lib/quests/types";

const candidates: QuestCandidate[] = [
  {
    id: "review-queue",
    unit: "reviews",
    target: 3,
    repo: "octo-org/api",
    difficulty: "normal",
    xp: 45,
    facts: [
      {
        kind: "waiting",
        what: "reviews",
        count: 5,
        repo: "octo-org/api",
        repoCount: 3,
      },
      { kind: "recent", unit: "reviews", count: 4 },
    ],
  },
  {
    id: "land-pr",
    unit: "prs",
    target: 1,
    repo: null,
    difficulty: "easy",
    xp: 40,
    facts: [
      { kind: "waiting", what: "ownPrs", count: 2 },
      { kind: "recent", unit: "prs", count: 6 },
    ],
  },
  {
    id: "steady-commits",
    unit: "commits",
    target: 12,
    repo: null,
    difficulty: "normal",
    xp: 120,
    facts: [{ kind: "recent", unit: "commits", count: 1200 }],
  },
  {
    id: "report-issue",
    unit: "issues_opened",
    target: 1,
    repo: null,
    difficulty: "stretch",
    xp: 0,
    facts: [{ kind: "recent", unit: "issues_opened", count: 0 }],
  },
];

type Reply = {
  intro: string;
  quests: Array<{ id: string; title: string; why: string }>;
};

const good: Reply = {
  intro: "3 PRs in octo-org/api are waiting on you. Let's be heroes.",
  quests: [
    {
      id: "review-queue",
      title: "Clear the queue",
      why: "5 PRs wait for your review, 3 of them in octo-org/api.",
    },
    {
      id: "land-pr",
      title: "Land it",
      why: "You have 2 open PRs. Get 1 over the line.",
    },
    {
      id: "steady-commits",
      title: "Keep the rhythm",
      why: "1,200 commits in the last 4 weeks. Aim for 12.",
    },
  ],
};

const reply = (change: (r: Reply) => void) => {
  const r: Reply = JSON.parse(JSON.stringify(good));
  change(r);
  return JSON.stringify(r);
};

describe("validateQuestCopy", () => {
  it("accepts a grounded reply, even wrapped in a code fence", () => {
    const result = validateQuestCopy(
      "```json\n" + JSON.stringify(good) + "\n```",
      candidates
    );
    expect(result).toEqual({
      ok: true,
      copy: {
        intro: good.intro,
        picks: good.quests.map(({ id, title, why }) => ({ id, title, why })),
      },
    });
  });

  it.each([
    [
      "an invented number",
      (r: Reply) => {
        r.quests[1].why = "You have 7 open PRs.";
      },
      "number 7",
    ],
    [
      "an invented repo",
      (r: Reply) => {
        r.quests[0].why = "Reviews wait in evil/repo.";
      },
      "repo evil/repo",
    ],
    [
      // Seen in the eval: Hindi copy transliterated the repo owner.
      "a repo name rewritten in another script",
      (r: Reply) => {
        r.quests[0].why = "ऑक्टो-ऑर्ग/api में 3 PR इंतज़ार कर रहे हैं।";
      },
      "a / outside a repo name",
    ],
    [
      "a quest that isn't a candidate",
      (r: Reply) => {
        r.quests[2].id = "speedrun";
      },
      "unknown quest",
    ],
    [
      "the same quest twice",
      (r: Reply) => {
        r.quests[2].id = "land-pr";
      },
      "duplicate",
    ],
    [
      "too few quests",
      (r: Reply) => {
        r.quests.pop();
      },
      "expected 3",
    ],
    [
      "a title that's too long",
      (r: Reply) => {
        r.quests[0].title = "x".repeat(61);
      },
      "longer than 60",
    ],
    [
      "markup",
      (r: Reply) => {
        r.quests[0].title = "<b>Clear</b>";
      },
      "markup",
    ],
    [
      "a link",
      (r: Reply) => {
        r.quests[0].why = "See www.example.com";
      },
      "link",
    ],
    [
      "an empty intro",
      (r: Reply) => {
        r.intro = "   ";
      },
      "intro is empty",
    ],
    [
      "an intro number from a quest that wasn't picked",
      (r: Reply) => {
        r.quests[2].id = "report-issue";
        r.quests[2].why = "Open 1 issue.";
        r.quests[2].title = "Bug hunter";
        r.intro = "1200 commits, wow.";
      },
      "intro: number 1200",
    ],
  ])("rejects %s", (_label, change, error) => {
    const result = validateQuestCopy(reply(change), candidates);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain(error);
  });

  it("rejects replies that aren't JSON", () => {
    expect(
      validateQuestCopy("Sure! Here are your quests.", candidates)
    ).toEqual({
      ok: false,
      error: "not JSON",
    });
  });

  it("asks for fewer quests when fewer exist", () => {
    const two = candidates.slice(0, 2);
    const result = validateQuestCopy(
      reply((r) => {
        r.quests.pop();
      }),
      two
    );
    expect(result.ok).toBe(true);
  });
});
