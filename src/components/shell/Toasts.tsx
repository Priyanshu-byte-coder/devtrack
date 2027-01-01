"use client";

import { useSyncExternalStore, type CSSProperties } from "react";
import { Toaster } from "sonner";
import PixelIcon from "./PixelIcon";

/** Where the phone tab bar can be: keep in step with overlays.css. */
const SMALL = "(max-width: 1023px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(SMALL);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const ICONS = {
  success: <PixelIcon name="check" />,
  error: <PixelIcon name="cross" />,
  warning: <PixelIcon name="alert" />,
  info: <PixelIcon name="info" />,
};

/**
 * Short messages: under the header on desktop, above the tab bar on phones,
 * next to Bit. Their look is in overlays.css.
 */
export default function Toasts() {
  const small = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(SMALL).matches,
    () => false
  );
  const bottom = "var(--toast-bottom)";

  return (
    <Toaster
      theme="dark"
      position={small ? "bottom-left" : "top-right"}
      offset={small ? { bottom, left: 16 } : { top: 92, right: 24 }}
      mobileOffset={{ bottom, left: 12, right: 12 }}
      icons={ICONS}
      style={{ "--width": "400px" } as CSSProperties}
    />
  );
}
