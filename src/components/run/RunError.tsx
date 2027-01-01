"use client";

import type { ReactNode } from "react";
import Run, { type RunScene } from "./Run";

/** An error boundary's screen: what happened, and a way to go on. */
export default function RunError({
  scene,
  title,
  retry,
  onRetry,
  children,
}: {
  scene: RunScene;
  title: string;
  retry: string;
  onRetry: () => void;
  children?: ReactNode;
}) {
  return (
    <Run scene={scene}>
      <div role="alert" className="run-copy">
        <h1 className="nd-h1">{title}</h1>
        <div className="nd-row">
          <button type="button" onClick={onRetry} className="nd-btn">
            {retry}
          </button>
          {children}
        </div>
      </div>
    </Run>
  );
}
