"use client";

import { useEffect, useRef } from "react";

/**
 * Loads the 3D stage once the page itself is ready. The root layout's head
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

    const start = async () => {
      const root = canvas.current?.closest("main");
      if (!root) return;
      try {
        const font = getComputedStyle(root).getPropertyValue("--font-game");
        const [{ mountStage }] = await Promise.all([
          import("./stage/stage"),
          // The tapes are drawn with this font, so it has to be there first.
          document.fonts.load(`40px ${font}`),
        ]);
        if (cancelled || !canvas.current || !bitButton.current) return;
        if (!bubble.current) return;
        dispose = mountStage({
          root,
          canvas: canvas.current,
          bitButton: bitButton.current,
          bubble: bubble.current,
        });
        canvas.current.dataset.ready = "";
      } catch {
        // No WebGL after all, or the chunk didn't load: the flat page.
        html.classList.remove("stage-on");
      }
    };

    if (document.readyState === "complete") void start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener("load", start);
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
