import * as Sentry from "@sentry/nextjs";

const REPORTED_KEY = "devtrack:stage-error-reported";

/**
 * A 3D scene failed and the page fell back to its flat version. Says why in
 * the console (Sentry is often blocked by ad blockers) and reports it to
 * Sentry once per browser session, so one reader doesn't fill the quota.
 */
export function reportStageError(scene: string, error: unknown) {
  console.warn(`[DevTrack] 3D ${scene} failed; showing the flat page.`, error);
  // openStage's own choice (a software renderer already found too slow here)
  // is expected, not a bug.
  if (error instanceof Error && /too slow/i.test(error.message)) return;
  try {
    if (sessionStorage.getItem(REPORTED_KEY)) return;
    sessionStorage.setItem(REPORTED_KEY, "1");
  } catch {
    // Storage blocked: report anyway.
  }
  Sentry.captureException(error, {
    level: "warning",
    tags: { stage: scene },
  });
}
