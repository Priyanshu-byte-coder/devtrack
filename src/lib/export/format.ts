export function formatDateLabel(dateInput: string): string {
  const parsed = new Date(`${dateInput}T00:00:00`);

  if (Number.isNaN(parsed.getTime())) {
    return dateInput;
  }

  return parsed.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatGeneratedTimestamp(date = new Date()): string {
  return date.toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function formatProgressValue(progress: number): string {
  return `${progress.toFixed(1)}%`;
}
