import type { HTMLAttributes, ReactNode } from "react";
import "./run.css";

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "bit-run": HTMLAttributes<HTMLElement> & { scene?: RunScene };
    }
  }
}

/** Running, at the end of the level, or stuck under a red block. */
export type RunScene = "run" | "edge" | "bump";

/**
 * Bit in his little level (public/bit-run.js), in the middle of the screen
 * with `children` under it. Works in server and client components: the script is a custom element, so it starts without React.
 * Server-rendered HTML needs the request's `nonce` for it (RunScreen).
 */
export default function Run({
  scene,
  nonce,
  children,
}: {
  scene?: RunScene;
  nonce?: string;
  children?: ReactNode;
}) {
  return (
    <>
      <script async src="/bit-run.js" nonce={nonce} />
      <bit-run scene={scene} className="run-view">
        {children}
      </bit-run>
    </>
  );
}
