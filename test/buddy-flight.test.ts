import { afterEach, describe, expect, it } from "vitest";
import {
  bitIsOut,
  borrowBuddy,
  bringBuddyHome,
  getHost,
  getTrip,
  hostBit,
  returnBit,
  sendBuddyAway,
  takeBit,
} from "@/components/buddy/flight";

afterEach(() => void bringBuddyHome());

describe("borrowBuddy", () => {
  it("empties the corner until he is given back", () => {
    const giveBack = borrowBuddy();
    expect(getTrip().away).toBe(true);
    giveBack();
    expect(getTrip().away).toBe(false);
  });

  it("leaves him to the page's own scene when that has him", () => {
    sendBuddyAway();
    borrowBuddy()();
    expect(getTrip().away).toBe(true);
  });
});

describe("takeBit", () => {
  afterEach(() => returnBit("scene"));

  it("keeps him out of the scene and the corner until he's returned", () => {
    takeBit();
    expect(bitIsOut()).toBe(true);
    expect(getTrip()).toEqual({ away: true, from: null, borrowed: true });
    // The page's scene comes and goes meanwhile.
    sendBuddyAway();
    expect(getTrip().borrowed).toBe(true);
    expect(bringBuddyHome()).toBe(false);
    expect(getTrip().away).toBe(true);
  });

  it("gives him back to the scene, which decides what's next", () => {
    takeBit();
    returnBit("scene");
    expect(bitIsOut()).toBe(false);
    expect(getTrip()).toEqual({ away: true, from: null });
    expect(bringBuddyHome()).toBe(true);
  });

  it("puts him down in the corner without another entrance", () => {
    takeBit();
    returnBit("corner");
    expect(getTrip()).toEqual({ away: false, from: null, landed: true });
    // Only the one who took him can return him.
    returnBit("scene");
    expect(getTrip().away).toBe(false);
  });
});

describe("hostBit", () => {
  it("keeps the newest scene when the one before it ends late", () => {
    const first = { sight: () => null };
    const second = { sight: () => null };
    const endFirst = hostBit(first);
    const endSecond = hostBit(second);
    endFirst();
    expect(getHost()).toBe(second);
    endSecond();
    expect(getHost()).toBeNull();
  });
});
