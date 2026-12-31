/** One day of someone's activity, oldest first in every list. */
export interface ActiveDay {
  date: string;
  count: number;
}

/** 0 for a day off, then 1 to 4 against the busiest day. */
export function dayLevel(count: number, max: number) {
  if (count <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((count / max) * 4)));
}

/** The busiest day, or null when every day is empty. */
export function bestDay(days: ActiveDay[]): ActiveDay | null {
  const best = days.reduce<ActiveDay | null>(
    (a, b) => (a && a.count >= b.count ? a : b),
    null
  );
  return best && best.count > 0 ? best : null;
}

export const formatDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

/** Every day of the window, days off included, so gaps show as gaps. */
export function fillDays(
  counts: Record<string, number>,
  days: number
): ActiveDay[] {
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(today - (days - 1 - i) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return { date, count: counts[date] ?? 0 };
  });
}
