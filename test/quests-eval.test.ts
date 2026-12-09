// @vitest-environment node
/**
 * Offline eval for Bit's Quest Board. Skipped unless QUEST_EVAL=1.
 *
 *   QUEST_EVAL=1 pnpm exec vitest run test/quests-eval.test.ts
 *
 * Runs ~20 fixture players through the real pipeline: buildCandidates, one
 * model call through generateQuestCopy (the production prompt and settings),
 * then the production validator. No GitHub calls. Reads GROQ_API_KEY from the
 * environment or .env.local.
 *
 * Options: GROQ_MODEL picks the model; QUEST_EVAL_RUNS repeats each player;
 * QUEST_EVAL_LIMIT runs only the first N players; QUEST_EVAL_PAUSE_MS spaces
 * calls for the free tier; QUEST_EVAL_REASONING=low|medium|high sets gpt-oss
 * reasoning effort (low is what #4202 makes the default).
 *
 * QUEST_EVAL_REPLAY=test-results/<file>.json re-scores saved replies against
 * the current validator without calling the model, so a validator change can
 * be checked against real model output for free.
 *
 * It reports the validator pass rate and why replies were rejected (hard
 * rules, enforced by code), and how often the model follows the prompt's
 * preferences (soft rules, only measured here). Full results are written to
 * test-results/, which git ignores.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildCandidates } from "@/lib/quests/candidates";
import {
  generateQuestCopy,
  type QuestCopyOutcome,
} from "@/lib/quests/generate";
import { QUESTS_PER_BOARD } from "@/lib/quests/template";
import { validateQuestCopy } from "@/lib/quests/validate";
import type { AppLocale } from "@/i18n/config";
import type {
  Opportunity,
  QuestCandidate,
  QuestId,
  QuestSignals,
} from "@/lib/quests/types";

const ENABLED = process.env.QUEST_EVAL === "1";
if (ENABLED && !process.env.GROQ_API_KEY && existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const RUNS = Math.max(1, Number(process.env.QUEST_EVAL_RUNS ?? 1));
/** Groq's free tier limits tokens per minute; a board uses up to ~2.5K. */
const PAUSE_MS = Number(process.env.QUEST_EVAL_PAUSE_MS ?? 12_000);
const REASONING = process.env.QUEST_EVAL_REASONING;
const REPLAY = process.env.QUEST_EVAL_REPLAY;

type Baseline = QuestSignals["baseline"];

const none: Opportunity = { count: 0, topRepo: null, topRepoCount: 0 };
const open = (count: number, topRepo?: string, topRepoCount = 0) => ({
  count,
  topRepo: topRepo ?? null,
  topRepoCount: topRepo ? topRepoCount : 0,
});

function player(
  name: string,
  locale: AppLocale,
  baseline: Partial<Baseline>,
  backlog: Partial<Omit<QuestSignals, "baseline">> = {}
) {
  const signals: QuestSignals = {
    baseline: {
      commits: 0,
      prs: 0,
      reviews: 0,
      issues_closed: 0,
      issues_opened: 0,
      open_source_prs: 0,
      ...baseline,
    },
    reviewsWaiting: none,
    assignedOpen: none,
    ownOpenPRs: none,
    ossOpenPRs: none,
    ...backlog,
  };
  return { name, locale, signals };
}

/** Archetypes, not real people. Counts are 28-day totals. */
const PLAYERS = [
  player("lurker", "en", {}),
  player("brand-new", "en", { commits: 3 }),
  player(
    "reviewer, one repo",
    "en",
    { commits: 40, prs: 6, reviews: 4 },
    { reviewsWaiting: open(5, "octo-org/api", 4) }
  ),
  player(
    "reviewer, spread out",
    "en",
    { commits: 60, prs: 10, reviews: 20 },
    { reviewsWaiting: open(7, "octo-org/api", 2) }
  ),
  player(
    "maintainer, drowning",
    "en",
    { commits: 120, prs: 14, reviews: 30, issues_closed: 22 },
    {
      reviewsWaiting: open(12, "vercel/next.js", 9),
      assignedOpen: open(18, "vercel/next.js", 15),
      ownOpenPRs: open(3, "vercel/next.js", 3),
    }
  ),
  player(
    "open-source regular",
    "en",
    { commits: 70, prs: 12, open_source_prs: 12, reviews: 2 },
    { ossOpenPRs: open(4), ownOpenPRs: open(1, "dana/dotfiles", 1) }
  ),
  player("open-source, nothing open", "en", {
    commits: 25,
    prs: 3,
    open_source_prs: 3,
  }),
  player("bot-like committer", "en", { commits: 1500 }),
  player("private-only", "en", {
    commits: 210,
    prs: 18,
    reviews: 25,
    issues_closed: 9,
  }),
  player(
    "solo builder",
    "en",
    { commits: 95, prs: 9, issues_opened: 4 },
    { ownOpenPRs: open(2, "sam-dev/pixel-forge", 2) }
  ),
  player(
    "team lead",
    "en",
    { commits: 30, prs: 8, reviews: 44, issues_closed: 6 },
    {
      reviewsWaiting: open(9, "acme/platform", 6),
      assignedOpen: open(4, "acme/platform", 3),
      ownOpenPRs: open(2, "acme/platform", 2),
    }
  ),
  player("weekend hacker", "en", { commits: 8, issues_opened: 1 }),
  player(
    "bug reporter",
    "en",
    { commits: 12, issues_opened: 15, reviews: 1 },
    { assignedOpen: open(1, "kde/plasma-desktop", 1) }
  ),
  player(
    "issue closer",
    "en",
    { commits: 45, prs: 5, issues_closed: 30 },
    { assignedOpen: open(6, "my-org/backend.service", 4) }
  ),
  player(
    "hindi reviewer",
    "hi",
    { commits: 52, prs: 7, reviews: 6 },
    { reviewsWaiting: open(3, "nikhil-k/upi-kit", 3) }
  ),
  player("hindi beginner", "hi", { commits: 5 }),
  player(
    "hindi open source",
    "hi",
    { commits: 34, prs: 4, open_source_prs: 5 },
    { ossOpenPRs: open(2) }
  ),
  player(
    "spanish maintainer",
    "es",
    { commits: 80, prs: 11, reviews: 15, issues_closed: 12 },
    {
      reviewsWaiting: open(4, "lucia-r/tiempo", 3),
      assignedOpen: open(5, "lucia-r/tiempo", 4),
    }
  ),
  player("spanish lurker", "es", {}),
  player(
    "spanish heavy committer",
    "es",
    { commits: 1240, prs: 40, open_source_prs: 2 },
    { ownOpenPRs: open(6, "pablo/api-gateway", 3) }
  ),
];

const SELECTED = PLAYERS.slice(
  0,
  Number(process.env.QUEST_EVAL_LIMIT ?? PLAYERS.length)
);

/** Quests that unblock someone else, which the prompt asks the model to prefer. */
const UNBLOCKING = new Set<QuestId>([
  "review-queue",
  "land-pr",
  "close-assigned",
  "oss-merge",
]);

const NUMBER_WORDS =
  /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|dozen|hundred|thousand)\b/gi;

interface RunResult {
  player: string;
  locale: AppLocale;
  run: number;
  candidates: QuestId[];
  ok: boolean;
  reason?: string;
  detail?: string;
  model?: string;
  ms: number;
  tokens?: { prompt: number; completion: number };
  picks?: Array<{ id: QuestId; title: string; why: string }>;
  intro?: string;
  raw?: string;
  /** Soft rules, measured only on accepted replies. */
  preferredUnblocking?: boolean | null;
  hasEasyOrNormal?: boolean | null;
  /** The validator already proved any number or repo in it is real. */
  introCitesFact?: boolean | null;
  numberWords?: string[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Records the last model reply so failures can be read, not just counted. */
function recordReplies() {
  const realFetch = globalThis.fetch;
  const last: {
    raw?: string;
    usage?: { prompt_tokens: number; completion_tokens: number };
    status?: number;
    retryAfter?: number;
  } = {};
  globalThis.fetch = async (input, init) => {
    if (REASONING && typeof init?.body === "string") {
      const body = JSON.parse(init.body);
      if (String(body.model).startsWith("openai/gpt-oss")) {
        init = {
          ...init,
          body: JSON.stringify({ ...body, reasoning_effort: REASONING }),
        };
      }
    }
    const res = await realFetch(input, init);
    last.status = res.status;
    last.retryAfter = Number(res.headers.get("retry-after") ?? 0) || undefined;
    const body = await res
      .clone()
      .json()
      .catch(() => null);
    last.raw = body?.choices?.[0]?.message?.content;
    last.usage = body?.usage;
    return res;
  };
  return { last, restore: () => (globalThis.fetch = realFetch) };
}

const CITES_FACT = /\p{Nd}|[A-Za-z0-9-]+\/[A-Za-z0-9._-]+/u;

function softChecks(
  candidates: QuestCandidate[],
  picks: QuestId[],
  intro: string
) {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const unblockingAvailable = candidates.filter((c) =>
    UNBLOCKING.has(c.id)
  ).length;
  const unblockingPicked = picks.filter((id) => UNBLOCKING.has(id)).length;
  return {
    // Did it pick as many unblocking quests as it could fit?
    preferredUnblocking:
      unblockingAvailable === 0
        ? null
        : unblockingPicked >= Math.min(unblockingAvailable, QUESTS_PER_BOARD),
    hasEasyOrNormal: candidates.some((c) => c.difficulty !== "stretch")
      ? picks.some((id) => byId.get(id)!.difficulty !== "stretch")
      : null,
    introCitesFact: CITES_FACT.test(intro),
  };
}

const pct = (n: number, d: number) =>
  d === 0 ? "n/a" : `${Math.round((100 * n) / d)}%`;

function report(results: RunResult[], reasoning = REASONING) {
  const ok = results.filter((r) => r.ok);
  const failed = results.filter((r) => !r.ok);
  const reasons = new Map<string, number>();
  for (const r of failed) {
    const key = `${r.reason}${r.detail ? `: ${r.detail}` : ""}`;
    reasons.set(key, (reasons.get(key) ?? 0) + 1);
  }
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  const at = (q: number) =>
    ms[Math.min(ms.length - 1, Math.floor(q * ms.length))];
  const tokens = results.filter((r) => r.tokens);
  const avg = (f: (r: RunResult) => number) =>
    tokens.length
      ? Math.round(tokens.reduce((s, r) => s + f(r), 0) / tokens.length)
      : 0;
  const soft = (
    key: "preferredUnblocking" | "hasEasyOrNormal" | "introCitesFact"
  ) => {
    const applicable = ok.filter(
      (r) => r[key] !== null && r[key] !== undefined
    );
    return `${applicable.filter((r) => r[key]).length}/${applicable.length}`;
  };
  const byLocale = (["en", "es", "hi"] as AppLocale[])
    .map((l) => {
      const rs = results.filter((r) => r.locale === l);
      return `${l} ${rs.filter((r) => r.ok).length}/${rs.length}`;
    })
    .join(", ");

  const lines = [
    `Model: ${[...new Set(results.map((r) => r.model).filter(Boolean))].join(", ") || "unknown"}; reasoning effort: ${reasoning ?? "model default"}`,
    `Replies accepted by the validator: ${ok.length}/${results.length} (${pct(ok.length, results.length)}); by language: ${byLocale}`,
    `Rejected: ${failed.length ? [...reasons].map(([k, n]) => `${n}× ${k}`).join("; ") : "none"}`,
    `Picked every unblocking quest it could: ${soft("preferredUnblocking")}`,
    `Included an easy or normal quest: ${soft("hasEasyOrNormal")}`,
    `Intro cites the player's data (a number or repo): ${soft("introCitesFact")}`,
    `Spelled-out numbers (not checked by the validator): ${ok.filter((r) => r.numberWords?.length).length} replies`,
    `Latency: p50 ${at(0.5)} ms, p95 ${at(0.95)} ms`,
    `Tokens per board: ${avg((r) => r.tokens!.prompt)} in, ${avg((r) => r.tokens!.completion)} out (max ${Math.max(0, ...tokens.map((r) => r.tokens!.completion))} out)`,
    "",
    "| Player | Lang | Result | Picks | Intro |",
    "|-|-|-|-|-|",
    ...results.map(
      (r) =>
        `| ${r.player}${RUNS > 1 ? ` #${r.run}` : ""} | ${r.locale} | ${r.ok ? "✓" : `✗ ${r.reason}${r.detail ? ` (${r.detail})` : ""}`} | ${(r.picks?.map((p) => p.id) ?? []).join(", ")} | ${(r.intro ?? "").replace(/\|/g, "\\|")} |`
    ),
  ];
  return lines.join("\n");
}

/** Fills in a result from the pipeline's outcome for one board. */
function score(
  result: RunResult,
  candidates: QuestCandidate[],
  outcome: QuestCopyOutcome,
  raw: string | undefined
) {
  result.ok = outcome.ok;
  result.raw = raw;
  if (outcome.ok) {
    const { intro, picks } = outcome.copy;
    Object.assign(result, {
      model: outcome.model ?? result.model,
      picks,
      intro,
      reason: undefined,
      detail: undefined,
      ...softChecks(
        candidates,
        picks.map((x) => x.id),
        intro
      ),
      numberWords:
        [intro, ...picks.flatMap((x) => [x.title, x.why])]
          .join(" ")
          .match(NUMBER_WORDS) ?? [],
    });
  } else {
    Object.assign(result, {
      reason: outcome.reason,
      detail: outcome.detail,
      picks: undefined,
      intro: undefined,
    });
  }
  return result;
}

function save(results: RunResult[], title: string, reasoning = REASONING) {
  const summary = `${title}\n${report(results, reasoning)}`;
  console.log(`\n${summary}\n`);
  mkdirSync("test-results", { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  writeFileSync(
    `test-results/quests-eval-${stamp}.json`,
    JSON.stringify({ summary, reasoning, results }, null, 2)
  );
  writeFileSync(`test-results/quests-eval-${stamp}.md`, summary);
}

describe.runIf(ENABLED)("Quest Board offline eval", () => {
  it.runIf(REPLAY)(
    "re-scores saved replies against the current validator",
    () => {
      const saved = JSON.parse(readFileSync(REPLAY!, "utf8")) as {
        results: RunResult[];
        summary: string;
        reasoning?: string;
      };
      const reasoning =
        saved.reasoning ??
        saved.summary.match(/reasoning effort: (low|medium|high)/)?.[1];
      const results = saved.results.map((r) => {
        const p = PLAYERS.find(
          (x) => x.name === r.player && x.locale === r.locale
        );
        if (!p) throw new Error(`unknown player ${r.player}`);
        // Only replies the model finished can be re-checked.
        if (!r.ok && r.reason !== "invalid") return r;
        const candidates = buildCandidates(p.signals);
        const raw =
          r.raw ?? JSON.stringify({ intro: r.intro, quests: r.picks ?? [] });
        const checked = validateQuestCopy(raw, candidates);
        const outcome: QuestCopyOutcome = checked.ok
          ? { ok: true, copy: checked.copy, model: r.model }
          : { ok: false, reason: "invalid", detail: checked.error };
        return score({ ...r }, candidates, outcome, raw);
      });
      save(
        results,
        `Replay of ${REPLAY} against the current validator`,
        reasoning
      );
      expect(results.length).toBe(saved.results.length);
    }
  );

  it.skipIf(REPLAY)(
    "runs every fixture player through the model and the validator",
    async () => {
      expect(process.env.GROQ_API_KEY, "GROQ_API_KEY is not set").toBeTruthy();
      const { last, restore } = recordReplies();
      const results: RunResult[] = [];
      try {
        for (let run = 1; run <= RUNS; run++) {
          for (const p of SELECTED) {
            const candidates = buildCandidates(p.signals);
            let outcome: Awaited<ReturnType<typeof generateQuestCopy>>;
            let ms = 0;
            // A 429 is the eval outrunning the free tier, not the model failing.
            for (let attempt = 0; ; attempt++) {
              const started = performance.now();
              outcome = await generateQuestCopy(candidates, p.locale);
              ms = Math.round(performance.now() - started);
              if (outcome.ok || last.status !== 429 || attempt === 4) break;
              await sleep((last.retryAfter ?? 20) * 1000 + 1000);
            }
            const result = score(
              {
                player: p.name,
                locale: p.locale,
                run,
                candidates: candidates.map((c) => c.id),
                ok: false,
                ms,
                tokens: last.usage && {
                  prompt: last.usage.prompt_tokens,
                  completion: last.usage.completion_tokens,
                },
              },
              candidates,
              outcome,
              last.raw
            );
            results.push(result);
            console.log(
              `${result.ok ? "✓" : "✗"} ${p.name} (${p.locale}) ${result.ok ? "" : `${result.reason} ${result.detail ?? ""}`}`
            );
            await sleep(PAUSE_MS);
          }
        }
      } finally {
        restore();
      }

      save(results, "Live run");

      // The eval reports; it only fails if nothing could be measured.
      expect(results.length).toBe(SELECTED.length * RUNS);
    },
    60 * 60 * 1000
  );
});
