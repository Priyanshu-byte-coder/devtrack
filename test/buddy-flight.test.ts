import { afterEach, describe, expect, it } from "vitest";
import {
  borrowBuddy,
  bringBuddyHome,
  getTrip,
  sendBuddyAway,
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
