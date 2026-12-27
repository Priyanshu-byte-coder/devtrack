/** Small helpers for the arena. Call `calm` in the browser only. */

export const calm = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const clamp = (v: number, from = 0, to = 1) =>
  Math.min(to, Math.max(from, v));

export const format = (value: number) => value.toLocaleString("en-US");
