export const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
export const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
/** The share of the way to go this frame, for smooth following. */
export const follow = (speed: number, dt: number) => 1 - Math.exp(-speed * dt);
