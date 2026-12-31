"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useState } from "react";
import Run from "@/components/run/Run";
import { THEME_KEY } from "@/components/theme/theme";

/*
 * Replaces the root layout when that fails, so the site's CSS and fonts may
 * be missing: everything this screen needs is in here or in public/.
 */
const CSS = `
@font-face { font-family: "Jersey 10"; src: url("/fonts/jersey-10.woff2") format("woff2"); }
body { margin: 0; background: #020204; color: #f1f4ff; font: 500 17px/1.4 system-ui, sans-serif; }
bit-run.run-view { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 30px; box-sizing: border-box; min-height: 100svh; margin: 0; padding: 24px 18px; text-align: center; }
h1 { margin: 0 0 22px; font: 400 clamp(52px, 7vw, 96px)/.8 "Jersey 10", system-ui, sans-serif; text-transform: uppercase; }
.actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; }
.actions > * { --line: #2fdc6c; display: inline-flex; align-items: center; min-height: 54px; box-sizing: border-box; padding: 4px 26px 6px; border: 3px solid var(--line); background: var(--line); color: #021207; font: 400 29px/1 "Jersey 10", system-ui, sans-serif; text-transform: uppercase; text-decoration: none; cursor: pointer; }
.actions > a { --line: #22d8ff; background: #0a0c14; color: #f1f4ff; }
.actions > a:hover { background: var(--line); color: #05070f; }
.actions > :focus-visible { outline: 3px solid #f1f4ff; outline-offset: 3px; }
html[data-theme="light"] body { background: #eaf4ff; color: #0a0f22; }
html[data-theme="light"] .actions > a:not(:hover) { border-color: #00a5c5; background: #fbfdff; color: #0a0f22; }
html[data-theme="light"] .actions > :focus-visible { outline-color: #0a5fd6; }
`;

/** The layout's head script is gone with the layout. */
function savedTheme() {
  try {
    return /^(light|daylight|modern-light-blue)$/.test(
      localStorage.getItem(THEME_KEY) ?? ""
    )
      ? "light"
      : "dark";
  } catch {
    return "dark";
  }
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [theme] = useState(savedTheme);

  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en" data-theme={theme} suppressHydrationWarning>
      <body>
        <title>Something broke · DevTrack</title>
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        <main>
          <Run scene="bump">
            <div role="alert">
              <h1>Something broke</h1>
              <div className="actions">
                <button type="button" onClick={reset}>
                  Try again
                </button>
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full reload after a crash */}
                <a href="/">Home</a>
              </div>
            </div>
          </Run>
        </main>
      </body>
    </html>
  );
}
