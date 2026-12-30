"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import Kart from "@/components/kart/Kart";

/*
 * Replaces the root layout when that fails, so the site's CSS and fonts may
 * be missing: everything this screen needs is in here or in public/.
 */
const CSS = `
@font-face { font-family: "Jersey 10"; src: url("/fonts/jersey-10.woff2") format("woff2"); }
body { margin: 0; background: #020204; color: #f1f4ff; font: 500 17px/1.4 system-ui, sans-serif; }
bit-kart.kart-view { display: block; box-sizing: border-box; height: 100svh; min-height: 430px; margin: 0; padding: clamp(22px, 4vw, 48px) clamp(18px, 5vw, 84px); }
h1 { margin: 0 0 22px; font: 400 clamp(64px, 9vw, 140px)/.8 "Jersey 10", system-ui, sans-serif; text-transform: uppercase; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; }
.actions > * { --line: #2fdc6c; display: inline-flex; align-items: center; min-height: 54px; box-sizing: border-box; padding: 4px 26px 6px; border: 3px solid var(--line); background: var(--line); color: #021207; font: 400 29px/1 "Jersey 10", system-ui, sans-serif; text-transform: uppercase; text-decoration: none; cursor: pointer; }
.actions > a { --line: #22d8ff; background: #0a0c14; color: #f1f4ff; }
.actions > a:hover { background: var(--line); color: #05070f; }
.actions > :focus-visible { outline: 3px solid #f1f4ff; outline-offset: 3px; }
`;

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body>
        <title>Something broke · DevTrack</title>
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        <main>
          <Kart scene="crash">
            <div role="alert">
              <h1>Total crash</h1>
              <div className="actions">
                <button type="button" onClick={reset}>
                  Try again
                </button>
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full reload after a crash */}
                <a href="/">Home</a>
              </div>
            </div>
          </Kart>
        </main>
      </body>
    </html>
  );
}
