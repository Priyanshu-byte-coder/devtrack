"use client";

import { useEffect } from "react";
import Link from "@/components/Link";
import KartError from "@/components/kart/KartError";

import * as Sentry from "@sentry/nextjs";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Log locally and report to Sentry in production
    console.error("[DevTrack] Application error:", error);
    if (process.env.NODE_ENV === "production") {
      Sentry.captureException(error);
    }
  }, [error]);

  return (
    <main>
      <KartError
        scene="bump"
        title="We hit a bump"
        retry="Try again"
        onRetry={reset}
      >
        <Link href="/dashboard" className="nd-btn nd-btn-alt">
          Dashboard
        </Link>
        {error.digest && (
          <p className="nd-note">
            Error ID: <code>{error.digest}</code>
          </p>
        )}
      </KartError>
    </main>
  );
}
