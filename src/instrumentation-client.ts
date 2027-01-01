import * as Sentry from "@sentry/nextjs";
import { sentryDsn, sentryEnvironment, traceRate } from "../sentry.shared";

Sentry.init({
  dsn: sentryDsn,
  environment: sentryEnvironment,
  tracesSampleRate: traceRate(0.1),
  enableLogs: true,
  // Record a replay only when a session hits an error, not every visit.
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 1.0,
  // Errors thrown by scripts that aren't DevTrack's: browser extensions
  // (MetaMask's inpage.js, executors/*.js, inject.js, any extension URL) and
  // the HUD Netlify injects on deploy previews. Each one also cost a replay.
  denyUrls: [
    /\/scripts\/inpage\.js/,
    /\/executors\/\d+\.js/,
    /\/inject\.js/,
    /^(chrome|moz|safari(-web)?)-extension:\/\//,
    /\/\.netlify\/scripts\//,
  ],
  ignoreErrors: ["Failed to connect to MetaMask"],
});

/*
 * The recorder is a fifth of the site's shared JavaScript, and most visits
 * never need it: it joins once the page has settled. Errors before that are
 * reported all the same, just without a replay.
 */
const addReplay = () =>
  setTimeout(() => {
    import("./sentry-replay").then(
      ({ replayIntegration }) => Sentry.addIntegration(replayIntegration()),
      () => {} // Blocked or offline: errors still get through.
    );
  }, 3000);
if (document.readyState === "complete") addReplay();
else window.addEventListener("load", addReplay, { once: true });

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
