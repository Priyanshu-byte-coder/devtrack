import * as THREE from "three";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";

const TURN = Math.PI * 2;

/** How far he has come: he hangs a little at the top, as in any good game. */
export const flight = (p: number) => p + (0.4 * Math.sin(TURN * p)) / TURN;

export interface Pose {
  /** Clock for idle motion. */
  t: number;
  dt: number;
  /** Where he turns to, in radians from the viewer. */
  yaw: number;
  aloft: boolean;
  /** Head over heels so far, in radians. */
  turned: number;
  /** Knees bent to jump, 0 to 1. */
  crouch: number;
  /** Long and thin, as things are at speed, 0 to 1. */
  stretch: number;
  /** Seconds since he landed, and how hard that was, 0 to 1. */
  landed: number;
  weight: number;
  running: boolean;
  /** What he looks at, -1 to 1 to his sides and down. */
  look: { x: number; y: number };
}

/** Bit on his way: his poses in the air, on his feet and at a run. */
export function createAcrobat(random: () => number) {
  const bit = createBit(random);
  // He turns over around his belt, not around his feet.
  const spin = new THREE.Group();
  spin.position.y = BIT_HEIGHT / 2;
  bit.root.position.y = -BIT_HEIGHT / 2;
  spin.add(bit.root);
  const root = new THREE.Group();
  root.add(spin);

  /* Eased, so that a new goal in mid-air doesn't make him twitch. */
  let raised = 0;
  let stretched = 0;
  let pace = 0;

  return {
    root,
    /** Standing there facing that way: he was drawn like that a moment ago. */
    face(yaw: number) {
      root.rotation.y = yaw;
      raised = stretched = pace = 0;
    },
    pose(p: Pose) {
      const { t, dt, turned } = p;
      const follow = (rate: number) => 1 - Math.exp(-rate * dt);
      raised += ((p.aloft ? 1 : 0) - raised) * follow(p.aloft ? 16 : 24);
      stretched += (p.stretch - stretched) * follow(24);
      pace += ((p.running ? 1 : 0) - pace) * follow(9);

      const spring =
        p.weight * Math.exp(-8 * p.landed) * Math.cos(19 * p.landed);
      const squat = 0.2 * p.crouch + 0.3 * spring - 0.12 * stretched;
      const girth = 1 + squat * 0.45;
      root.scale.set(girth, 1 - squat, girth);

      // The shorter way around.
      const away = p.yaw - root.rotation.y;
      root.rotation.y += (away - TURN * Math.round(away / TURN)) * follow(13);
      spin.rotation.x = turned;

      const calm = 1 - raised;
      bit.head.rotation.y +=
        (p.look.x * 0.75 * calm - bit.head.rotation.y) * follow(12);
      bit.head.rotation.x +=
        (p.look.y * 0.35 * calm - bit.head.rotation.x) * follow(12);

      const tuck = Math.sin(turned / 2) ** 2;
      const swing = Math.sin(t * 16) * pace * calm;
      const out = Math.max(0, spring) * 1.1;
      const arm = 0.12 + raised * 2.3 * (1 - tuck * 0.7) + out;
      bit.armL.rotation.set(-tuck * 1.5 + swing, 0, -arm);
      bit.armR.rotation.set(-tuck * 1.5 - swing, 0, arm);
      bit.legL.rotation.x = -raised * 0.8 - tuck * 0.7 - swing;
      bit.legR.rotation.x = raised * 0.6 - tuck * 2.1 + swing;
      bit.body.position.y =
        0.5 +
        Math.abs(Math.sin(t * 16)) * 0.8 * pace * calm +
        Math.sin(t * 2.4) * 0.12 * calm * (1 - pace);
      bit.mouth.scale.y = 1 + raised;
      const shut = t % 3.7 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    },
  };
}
