/**
 * Lets a page's 3D scene borrow Bit: while he is away the corner is empty, and
 * when the scene is done with him he flies from there to the corner and stays.
 */
export interface Spot {
  /** Where his feet are, in viewport pixels. */
  x: number;
  y: number;
  /** How tall he is there, in pixels. */
  height: number;
}

interface Trip {
  away: boolean;
  /** Where he took off from. Null when he just turns up in the corner. */
  from: Spot | null;
  /** Something other than the page's scene has him: scrolling won't bring him. */
  borrowed?: boolean;
}

/** Milliseconds from take-off to the corner. */
export const FLIGHT_MS = 1300;

const HOME: Trip = { away: false, from: null };
let trip = HOME;
let present = false;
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
  present = value;
}

export function sendBuddyAway() {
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
  if (!trip.away) return false;
  if (from && !present) return false;
  update({ away: false, from });
  return true;
}
