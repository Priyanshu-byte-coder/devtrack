import { MathUtils } from "three";

/** Seconds from night to day, like the sky's (nd/stage/daylight.ts). */
const DAWN = 1.5;

/**
 * A shader uniform that is 0 at night and 1 by day, for blocks that are dark
 * glass at night: in the sun they'd be black holes. Update it every frame.
 */
export function createDawn() {
  const sun = () =>
    document.documentElement.dataset.theme === "light" ? 1 : 0;
  const day = { value: sun() };
  return {
    day,
    update(dt: number) {
      day.value += MathUtils.clamp(sun() - day.value, -dt / DAWN, dt / DAWN);
    },
  };
}
