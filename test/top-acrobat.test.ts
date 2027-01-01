import type { Object3D } from "three";
import { describe, expect, it } from "vitest";
import {
  createAcrobat,
  flight,
  type Pose,
} from "@/components/top/stage/acrobat";

const still: Pose = {
  t: 1,
  dt: 1 / 60,
  yaw: 0,
  aloft: false,
  turned: 0,
  crouch: 0,
  stretch: 0,
  landed: 9,
  weight: 0,
  running: false,
  look: { x: 0, y: 0 },
};

/** How far any of his parts is turned from where it is in `before`. */
const turns = (root: Object3D) => {
  const all: number[] = [];
  root.traverse(({ rotation }) => all.push(rotation.x, rotation.y, rotation.z));
  return all;
};

describe("Bit on his way", () => {
  it("sets off the way he stands, whatever he did last time", () => {
    const bit = createAcrobat(() => 0.5);
    bit.face(0.3);
    bit.pose({ ...still, yaw: 0.3 });
    const first = turns(bit.root);

    // Handed over in the middle of things, without coming to rest.
    for (let i = 0; i < 20; i++)
      bit.pose({ ...still, yaw: 0.3, aloft: true, stretch: 1, running: true });
    expect(turns(bit.root)).not.toEqual(first);

    bit.face(0.3);
    bit.pose({ ...still, yaw: 0.3 });
    turns(bit.root).forEach((turn, i) => expect(turn).toBeCloseTo(first[i], 5));
  });

  it("gets where he's going, and only ever forward", () => {
    expect(flight(0)).toBe(0);
    expect(flight(1)).toBeCloseTo(1, 10);
    for (let p = 0.05; p <= 1; p += 0.05)
      expect(flight(p)).toBeGreaterThan(flight(p - 0.05));
  });
});
