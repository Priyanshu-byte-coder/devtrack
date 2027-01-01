/** How far the gate stands open: the page moves it, the 3D scene follows. */
export type DoorState = "ajar" | "near" | "open";

let state: DoorState = "ajar";

export const getDoor = () => state;
export const setDoor = (next: DoorState) => void (state = next);
