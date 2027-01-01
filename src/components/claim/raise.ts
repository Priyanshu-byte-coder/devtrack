/** How high the flag flies: the button moves it, the 3D scene follows. */
export type FlagState = "low" | "near" | "raised";

let state: FlagState = "low";

export const getFlag = () => state;
export const setFlag = (next: FlagState) => void (state = next);
