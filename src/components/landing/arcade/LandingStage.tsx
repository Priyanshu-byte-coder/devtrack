"use client";

import { useEffect, useRef } from "react";
import { early } from "@/components/nd/stage/early";
import { loadFonts } from "@/components/nd/stage/loadFonts";
import { reportStageError } from "@/components/nd/stage/reportStageError";
import { takeTurn } from "@/components/nd/stage/turn";

const loadStage = early(() =>
  Promise.all([
    import("./stage/stage"),
    import("@/components/nd/stage/openStage"),
  ])
);

/**
 * Loads the 3D stage as soon as the page answers. The root layout's head
 * script decides before first paint whether this browser gets it, and marks
 * <html> with `stage-on`, so the layout never changes under the reader.
 */
export default function LandingStage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bitButton = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const html = document.documentElement;
    if (!html.classList.contains("stage-on")) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;
    const done = takeTurn();

    const start = async () => {
      const root = canvas.current?.closest("main");
      if (!root) return;
      try {
        const font = getComputedStyle(root).getPropertyValue("--font-game");
        const [[{ mountStage }, { openStage }]] = await Promise.all([
          loadStage(),
          // The tapes are drawn with this font, so it has to be there first.
          loadFonts("40px", font),
        ]);
        if (cancelled || !canvas.current) return;
        if (!bitButton.current || !bubble.current) return;
        dispose = mountStage({
          // A software renderer that can't keep up: the flat page after all.
          stage: openStage(canvas.current, () => {
            if (cancelled) return;
            dispose?.();
            dispose = undefined;
            html.classList.remove("stage-on");
          }),
          root,
          bitButton: bitButton.current,
          bubble: bubble.current,
          onReady: done,
        });
      } catch (error) {
        // No WebGL after all, or the chunk didn't load: the flat page.
        reportStageError("landing", error);
        if (!cancelled) html.classList.remove("stage-on");
        done();
      }
    };

    void start();
    return () => {
      cancelled = true;
      done();
      dispose?.();
    };
  }, []);

  return (
    <div className="lp-stage">
      <canvas ref={canvas} aria-hidden="true" />
      <button
        ref={bitButton}
        type="button"
        aria-label="Bit, the DevTrack mascot. Click to make him jump."
      />
      <div ref={bubble} className="lp-bubble" aria-hidden="true" />
    </div>
  );
}
