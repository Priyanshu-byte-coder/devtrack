"use client";

import { useEffect, useRef } from "react";
import type { CreateProp } from "./stage/mountProp";

/**
 * A page's 3D object, drawn behind its hero (<PageHero stage>). Each page has
 * a small client component that names its object:
 *
 *   const load = () => import("./pyramid").then((m) => m.createPyramid);
 *   export default function Pyramid({ data }) {
 *     return <PropStage load={load} data={data} />;
 *   }
 *
 * three.js loads after the page itself. Browsers without WebGL, with data
 * saver on or under automation get an empty box, so nothing the reader needs
 * may exist only in here. `load` and `data` are read once, on mount.
 */
export default function PropStage<D = undefined>({
  load,
  data,
}: {
  load: () => Promise<CreateProp<D>>;
  data?: D;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ load, data });

  useEffect(() => {
    // Decided by the root layout's head script.
    if (!document.documentElement.classList.contains("stage-on")) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;

    const start = async () => {
      try {
        const [{ mountProp }, create] = await Promise.all([
          import("./stage/mountProp"),
          latest.current.load(),
        ]);
        if (cancelled || !canvas.current) return;
        dispose = mountProp(canvas.current, create, latest.current.data as D);
        canvas.current.dataset.ready = "";
      } catch {
        // No WebGL after all, or the chunk didn't load: the page works without.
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
    <div className="nd-stage" aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}
