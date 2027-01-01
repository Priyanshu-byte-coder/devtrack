"use client";

import { useEffect, useRef } from "react";
import type { CreateProp } from "./stage/mountProp";
import { early } from "./stage/early";
import { reportStageError } from "./stage/reportStageError";
import { takeTurn } from "./stage/turn";

const loadStage = early(() =>
  Promise.all([import("./stage/mountProp"), import("./stage/openStage")])
);

/**
 * A page's 3D object, drawn behind its hero (<PageHero stage>). Each page has
 * a small client component that names its object:
 *
 *   const load = early(() =>
 *     import("./pyramid").then((m) => m.createPyramid)
 *   );
 *   export default function Pyramid({ data }) {
 *     return <PropStage load={load} data={data} />;
 *   }
 *
 * three.js starts loading once the page itself answers. Browsers without WebGL, with data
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
    const done = takeTurn();

    const start = async () => {
      try {
        const [[{ mountProp }, { openStage }], create] = await Promise.all([
          loadStage(),
          latest.current.load(),
        ]);
        if (cancelled || !canvas.current) return;
        dispose = mountProp(
          // A software renderer that can't keep up: the page without it.
          openStage(canvas.current, () => {
            if (cancelled) return;
            dispose?.();
            dispose = undefined;
            delete canvas.current?.dataset.ready;
          }),
          create,
          latest.current.data as D,
          done
        );
      } catch (error) {
        // No WebGL after all, or the chunk didn't load: the page works without.
        reportStageError("prop", error);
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
    <div className="nd-stage" aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}
