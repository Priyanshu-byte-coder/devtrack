import { describeFact } from "./candidates";
import { QUESTS_PER_BOARD } from "./template";
import type { QuestCandidate, QuestId } from "./types";

export const LIMITS = { title: 60, why: 140, intro: 160 } as const;

export interface QuestCopy {
  intro: string;
  picks: Array<{ id: QuestId; title: string; why: string }>;
}

export type QuestCopyResult =
  { ok: true; copy: QuestCopy } | { ok: false; error: string };

const NUMBER = /\p{Nd}+(?:[.,]\p{Nd}+)*/gu;
const REPO = /[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+/g;
const URL_LIKE = /(https?:\/\/|www\.)/i;

function numbersIn(text: string): string[] {
  return (text.match(NUMBER) ?? []).map((n) => n.replace(/[.,]/g, ""));
}

/** Numbers and repos a quest's copy may mention: its target and its facts. */
function allowance(candidate: QuestCandidate) {
  const numbers = new Set<string>([String(candidate.target)]);
  const repos = new Set<string>();
  if (candidate.repo) repos.add(candidate.repo.toLowerCase());
  for (const fact of candidate.facts) {
    for (const n of numbersIn(describeFact(fact))) numbers.add(n);
    if (fact.kind === "waiting" && fact.repo)
      repos.add(fact.repo.toLowerCase());
  }
  return { numbers, repos };
}

function grounded(
  text: string,
  allowed: { numbers: Set<string>; repos: Set<string> }
): string | null {
  for (const n of numbersIn(text)) {
    if (!allowed.numbers.has(n)) return `number ${n} is not in the data`;
  }
  for (const match of text.match(REPO) ?? []) {
    // Repo names may contain dots, so a full stop after one gets matched too.
    const repo = match.replace(/\.+$/, "").toLowerCase();
    if (!allowed.repos.has(repo)) return `repo ${repo} is not in the data`;
  }
  // The prompt allows "/" only inside a repo name. One left over is a repo
  // the pattern can't read, such as an owner rewritten in another script.
  if (text.replace(REPO, "").includes("/")) return "a / outside a repo name";
  return null;
}

function clean(
  value: unknown,
  max: number,
  field: string
): string | { error: string } {
  if (typeof value !== "string") return { error: `${field} is not a string` };
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return { error: `${field} is empty` };
  if (text.length > max) return { error: `${field} is longer than ${max}` };
  if (/[<>]/.test(text)) return { error: `${field} contains markup` };
  if (URL_LIKE.test(text)) return { error: `${field} contains a link` };
  return text;
}

function parseJson(raw: string): unknown {
  const unfenced = raw.replace(/```(?:json)?/gi, "");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(unfenced.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Checks the model's reply before anyone sees it. It may only pick quests
 * from `candidates` and only quote numbers and repos from their facts. Any
 * miss rejects the whole reply, and the board falls back to templates.
 */
export function validateQuestCopy(
  raw: string,
  candidates: QuestCandidate[]
): QuestCopyResult {
  const parsed = parseJson(raw) as { intro?: unknown; quests?: unknown } | null;
  if (!parsed || typeof parsed !== "object")
    return { ok: false, error: "not JSON" };
  if (!Array.isArray(parsed.quests))
    return { ok: false, error: "quests missing" };

  const expected = Math.min(QUESTS_PER_BOARD, candidates.length);
  if (parsed.quests.length !== expected) {
    return {
      ok: false,
      error: `expected ${expected} quests, got ${parsed.quests.length}`,
    };
  }

  const byId = new Map(candidates.map((c) => [c.id, c]));
  const picks: QuestCopy["picks"] = [];
  const introAllowed = { numbers: new Set<string>(), repos: new Set<string>() };

  for (const entry of parsed.quests as Array<Record<string, unknown>>) {
    const candidate = byId.get(entry?.id as QuestId);
    if (!candidate)
      return { ok: false, error: `unknown quest ${String(entry?.id)}` };
    if (picks.some((p) => p.id === candidate.id)) {
      return { ok: false, error: `duplicate quest ${candidate.id}` };
    }
    const title = clean(entry.title, LIMITS.title, "title");
    if (typeof title !== "string") return { ok: false, error: title.error };
    const why = clean(entry.why, LIMITS.why, "why");
    if (typeof why !== "string") return { ok: false, error: why.error };

    const allowed = allowance(candidate);
    const problem = grounded(`${title} ${why}`, allowed);
    if (problem) return { ok: false, error: `${candidate.id}: ${problem}` };

    allowed.numbers.forEach((n) => introAllowed.numbers.add(n));
    allowed.repos.forEach((r) => introAllowed.repos.add(r));
    picks.push({ id: candidate.id, title, why });
  }

  const intro = clean(parsed.intro, LIMITS.intro, "intro");
  if (typeof intro !== "string") return { ok: false, error: intro.error };
  const problem = grounded(intro, introAllowed);
  if (problem) return { ok: false, error: `intro: ${problem}` };

  return { ok: true, copy: { intro, picks } };
}
