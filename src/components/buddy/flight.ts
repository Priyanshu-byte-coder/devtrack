/**
 * Where Bit is, so there's only ever one of him. A page's 3D scene can borrow
 * him from his corner, which is empty while he's `away`; when the scene is done
 * with him he flies from there to the corner and stays. And somebody can take
 * him `out` onto the page itself (top/stage/guide.ts): a scene with him in it
 * mustn't draw him while `bitIsOut()`.
 */
export interface Spot {
  /** Where his feet are, in viewport pixels. */
  x: number;
  y: number;
  /** How tall he is there, in pixels. */
  height: number;
}

/** Bit as he's seen in a picture: enough to go on from there in another. */
export interface Sight extends Spot {
  /** Radians he's turned to the viewer's right. */
  yaw: number;
  /** Radians the viewer looks down on him. */
  pitch: number;
  /** Radians he leans to the right, as things do at the edge of a picture. */
  lean: number;
}

/** Something flat as it's seen in a picture, like a key of the board. */
export interface Tile {
  /** Its centre, in viewport pixels. */
  x: number;
  y: number;
  /** Its lower edge from left to right, and its left one from bottom to top. */
  right: { x: number; y: number };
  up: { x: number; y: number };
}

/** A page's scene with Bit in it. */
export interface Host {
  /** How he looks in it now, or would. Null while there's no picture yet. */
  sight(): Sight | null;
  /** The same on the thing in the scene that opens `href`, and that thing. */
  key?(href: string): (Sight & { tile: Tile }) | null;
  /** He's back in so many seconds: be somewhere the visitor can see. */
  expect?(seconds: number): void;
}

interface Trip {
  away: boolean;
  /** Where he took off from. Null when he just turns up in the corner. */
  from: Spot | null;
  /** Something other than the page's scene has him: scrolling won't bring him. */
  borrowed?: boolean;
  /** He's in the corner already, on his own feet: nothing to play. */
  landed?: boolean;
}

/** Milliseconds from take-off to the corner. */
export const FLIGHT_MS = 1300;

const HOME: Trip = { away: false, from: null };
let trip = HOME;
let present = false;
let out = false;
let host: Host | null = null;
const listeners = new Set<() => void>();

function update(next: Trip) {
  trip = next;
  listeners.forEach((listener) => listener());
}

export function subscribeTrip(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const getTrip = () => trip;
export const getServerTrip = () => HOME;

/** Set by the corner Bit: false while the visitor keeps him hidden. */
export function setBuddyPresent(value: boolean) {
  if (present === value) return;
  present = value;
  listeners.forEach((listener) => listener());
}

/** He's on this page, in his corner or away from it. */
export const isBuddyPresent = () => present;

/** The scene that has him, for as long as it's there: call the result to end. */
export function hostBit(next: Host) {
  host = next;
  return () => {
    if (host === next) host = null;
  };
}

export const getHost = () => host;

/** Somebody took him out of the scene and the corner: neither may show him. */
export const bitIsOut = () => out;

/** Takes him from wherever he is. End it with `returnBit`. */
export function takeBit() {
  out = true;
  update({ away: true, from: null, borrowed: true });
}

/** Back into the scene, or into the corner once he stands there. */
export function returnBit(to: "scene" | "corner") {
  if (!out) return;
  out = false;
  update(
    to === "scene"
      ? { away: true, from: null }
      : { away: false, from: null, landed: true }
  );
}

export function sendBuddyAway() {
  if (out) return;
  update({ away: true, from: null });
}

/**
 * Takes Bit out of the corner for as long as something on top of the page has
 * him; call the result to send him back. If the page's own scene has him
 * already, that scene decides when he goes home.
 */
export function borrowBuddy() {
  if (trip.away) return () => {};
  update({ away: true, from: null, borrowed: true });
  return () => void bringBuddyHome();
}

/** False when there's nobody to come home (hidden, or home already). */
export function bringBuddyHome(from: Spot | null = null) {
  if (out || !trip.away) return false;
  if (from && !present) return false;
  update({ away: false, from });
  return true;
}
