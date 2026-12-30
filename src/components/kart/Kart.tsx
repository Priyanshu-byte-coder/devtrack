import type { HTMLAttributes, ReactNode } from "react";
import "./kart.css";

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "bit-kart": HTMLAttributes<HTMLElement> & { scene?: KartScene };
    }
  }
}

/** Driving, or where the kart came to a stop. */
export type KartScene = "drive" | "cliff" | "bump" | "crash" | "pit" | "empty";

/**
 * Bit's kart (public/kart.js), filling the screen under the header, with
 * `children` in the sky above the road. Works in server and client
 * components: the script is a custom element, so it starts without React.
 * Server-rendered HTML needs the request's `nonce` for it (KartScreen).
 */
export default function Kart({
  scene,
  nonce,
  children,
}: {
  scene?: KartScene;
  nonce?: string;
  children?: ReactNode;
}) {
  return (
    <>
      <script async src="/kart.js" nonce={nonce} />
      <bit-kart scene={scene} className="kart-view">
        {children}
      </bit-kart>
    </>
  );
}
