import * as Sentry from "@sentry/nextjs";
import { sentryDsn, sentryEnvironment, traceRate } from "../sentry.shared";

Sentry.init({
  dsn: sentryDsn,
  environment: sentryEnvironment,
  tracesSampleRate: traceRate(0.1),
  enableLogs: true,
  integrations: [Sentry.replayIntegration()],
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

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
