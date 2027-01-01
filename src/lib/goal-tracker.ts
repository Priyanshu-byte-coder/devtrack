import { serverMessage } from "@/i18n/server-message";
import { isActivityDerivedGoalUnit } from "@/lib/goal-units";

type Recurrence = "none" | "weekly" | "monthly";
export type GoalCategory = "side-project" | "work" | "dsa" | "open-source";

export function formatGoalWeek(
  weekStart: string,
  locale = "en-US",
  formatRange = ({ start, end }: { start: string; end: string }) =>
    `${start} – ${end}`
): string {
  const start = new Date(weekStart);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  const format = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return formatRange({ start: format.format(start), end: format.format(end) });
}

export interface CreateGoalPayload {
  title: string;
  target: number;
  unit: string;
  recurrence: Recurrence;
  deadline: string | null;
  category?: GoalCategory | null;
}

interface SubmitGoalOptions {
  fetchImpl?: typeof fetch;
  payload: CreateGoalPayload;
  handleSync: () => Promise<unknown>;
  loadGoals: () => Promise<unknown>;
  /** The API's own message is only shown to people reading in English. */
  locale?: string;
  messages?: {
    createFailed?: string;
    refreshFailed?: string;
  };
}

export interface SubmitGoalResult {
  created: boolean;
  error: string | null;
}

const DEFAULT_CREATE_FAILED_MESSAGE =
  "Failed to create goal. Please try again.";
const DEFAULT_REFRESH_FAILED_MESSAGE =
  "Goal created, but refreshing goals failed. Please try refreshing.";

export async function submitGoalWithRefresh({
  fetchImpl = fetch,
  payload,
  handleSync,
  loadGoals,
  locale = "en",
  messages,
}: SubmitGoalOptions): Promise<SubmitGoalResult> {
  const createFailedMessage =
    messages?.createFailed ?? DEFAULT_CREATE_FAILED_MESSAGE;
  const refreshFailedMessage =
    messages?.refreshFailed ?? DEFAULT_REFRESH_FAILED_MESSAGE;
  let response: Response;

  try {
    response = await fetchImpl("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    return {
      created: false,
      error: createFailedMessage,
    };
  }

  if (!response.ok) {
    let message = createFailedMessage;
    try {
      const data = (await response.json()) as { error?: string };
      message = serverMessage(locale, data.error, createFailedMessage);
    } catch {
      // keep fallback message
    }
    return {
      created: false,
      error: message,
    };
  }

  try {
    if (isActivityDerivedGoalUnit(payload.unit)) {
      await handleSync();
    } else {
      await loadGoals();
    }
  } catch (e) {
    return {
      created: true,
      error: refreshFailedMessage,
    };
  }

  return {
    created: true,
    error: null,
  };
}

export const TRANSLATABLE_GOAL_UNITS = [
  "commits",
  "prs",
  "hours",
  "streak",
  "language",
] as const;

export type TranslatableGoalUnit = (typeof TRANSLATABLE_GOAL_UNITS)[number];

const TRANSLATABLE_UNIT_SET = new Set<string>(TRANSLATABLE_GOAL_UNITS);

/** Formats a goal unit with a translator when it is one of the known pluralizable units. */
export function formatGoalUnit(
  unit: string,
  count: number,
  translate: (unit: TranslatableGoalUnit, count: number) => string
): string {
  return TRANSLATABLE_UNIT_SET.has(unit)
    ? translate(unit as TranslatableGoalUnit, count)
    : unit;
}

export type GoalStatusFilter = "all" | "active" | "completed";

interface FilterableGoal {
  title: string;
  target: number;
  current: number;
  category?: GoalCategory | null;
}

export interface GoalFilters {
  query?: string;
  status?: GoalStatusFilter;
  category?: GoalCategory | null;
}

/**
 * Narrows a goal list by title search, completion status and category.
 * All provided filters must match. The title match is case-insensitive and
 * ignores surrounding whitespace in the query.
 */
export function filterGoals<T extends FilterableGoal>(
  goals: T[],
  { query = "", status = "all", category = null }: GoalFilters
): T[] {
  const needle = query.trim().toLowerCase();
  return goals.filter((goal) => {
    if (needle && !goal.title.toLowerCase().includes(needle)) return false;
    if (category && goal.category !== category) return false;
    const completed = goal.current >= goal.target;
    if (status === "active") return !completed;
    if (status === "completed") return completed;
    return true;
  });
}

/** The search box is only useful once the list is longer than this. */
export const GOAL_SEARCH_MIN_GOALS = 5;

export interface GoalFilterVisibility {
  search: boolean;
  status: boolean;
}

/**
 * Decides which filter controls can actually narrow the list: search needs
 * more than GOAL_SEARCH_MIN_GOALS goals, the status tabs need at least one
 * active and one completed goal.
 */
export function shouldShowGoalFilters(
  goals: Pick<FilterableGoal, "target" | "current">[]
): GoalFilterVisibility {
  const completed = goals.filter((goal) => goal.current >= goal.target).length;
  return {
    search: goals.length > GOAL_SEARCH_MIN_GOALS,
    status: completed > 0 && completed < goals.length,
  };
}
