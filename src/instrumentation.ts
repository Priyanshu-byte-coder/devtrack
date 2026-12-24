import * as Sentry from "@sentry/nextjs";

import { warnRateLimitConfiguration } from "./lib/rate-limit";

export async function register() {
  warnRateLimitConfiguration();
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

// Errors thrown in Server Components, route handlers and the proxy.
export const onRequestError = Sentry.captureRequestError;
