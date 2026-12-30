"use client";

import type { ReactNode } from "react";
import Kart, { type KartScene } from "./Kart";

/** An error boundary's screen: what happened, and a way to go on. */
export default function KartError({
  scene,
  title,
  retry,
  onRetry,
  children,
}: {
  scene: KartScene;
  title: string;
  retry: string;
  onRetry: () => void;
  children?: ReactNode;
}) {
  return (
    <Kart scene={scene}>
      <div role="alert" className="kart-copy">
        <h1 className="nd-h1">{title}</h1>
        <div className="nd-row">
          <button type="button" onClick={onRetry} className="nd-btn">
            {retry}
          </button>
          {children}
        </div>
      </div>
    </Kart>
  );
}
