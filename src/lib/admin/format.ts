/** Dates and numbers on /admin. Everything is in UTC, like the jobs. */
const number = new Intl.NumberFormat("en");
const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const time = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

export const formatNumber = (value: number | null) =>
  value === null ? "–" : number.format(value);

export const formatDay = (value: string) => day.format(new Date(value));

export const formatTime = (value: string) =>
  `${time.format(new Date(value))} UTC`;

export const daysAgo = (value: string, now = Date.now()) =>
  Math.floor((now - Date.parse(value)) / 86_400_000);

export function timeAgo(value: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(value)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
