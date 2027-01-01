import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createCarpet, pictureOf } from "@/components/top/stage/carpet";
import { TOP_COUNTRIES, TOP_LANGUAGES } from "@/lib/top-developers";

const lists = [
  ...TOP_LANGUAGES.map(({ slug }) => `/top/${slug}`),
  ...TOP_COUNTRIES.map(({ slug }) => `/top/country/${slug}`),
];

describe("pictureOf", () => {
  it.each(lists)("has a whole picture of %s", (href) => {
    const picture = pictureOf(href)!;
    expect(picture).toHaveLength(18 * 12);
    for (const { color } of picture)
      expect(color).toMatch(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    // A language's syntax is cut into its floor; a flag is flat.
    expect(picture.some(({ sunk }) => sunk)).toBe(!href.includes("country"));
  });

  it("has none of a list that doesn't exist", () => {
    expect(pictureOf("/top/cobol")).toBeNull();
    expect(pictureOf("/top/country/atlantis")).toBeNull();
    expect(pictureOf("/top")).toBeNull();
  });
});

describe("createCarpet", () => {
  const tile = {
    x: 200,
    y: 200,
    right: { x: 180, y: 0 },
    up: { x: 0, y: 120 },
  };

  it.each([
    [1440, 900],
    [2560, 1080],
    [1024, 768],
    [820, 1180],
    [390, 844],
    [844, 390],
    [320, 568],
  ])("covers a screen of %i x %i while he runs", (width, height) => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const carpet = createCarpet(random);
    carpet.resize(width, height);
    carpet.lift(pictureOf("/top/country/india")!, tile, 0);
    carpet.scene.updateMatrixWorld();
    carpet.camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    const spot = new THREE.Vector2();
    // Seams between the blocks are closed by the plane under them.
    const open = () => {
      const holes: string[] = [];
      for (const x of [-0.99, -0.5, 0, 0.5, 0.99])
        for (const y of [-0.99, -0.5, 0, 0.5, 0.99]) {
          ray.setFromCamera(spot.set(x, y), carpet.camera);
          if (!ray.intersectObjects(carpet.scene.children, false).length)
            holes.push(`${x}, ${y}`);
        }
      return holes;
    };

    expect(carpet.covers(0.3)).toBe(false);
    for (let now = 0; now < 3; now += 1 / 30) {
      carpet.update(now, 1 / 30, now > 1.3 ? 7 : 0);
      if (carpet.covers(now) && Math.round(now * 30) % 10 === 0) {
        carpet.scene.updateMatrixWorld();
        expect(open()).toEqual([]);
      }
    }

    carpet.fall(3);
    expect(carpet.covers(3)).toBe(false);
    carpet.update(3.5, 1 / 30, 0);
    expect(carpet.active).toBe(true);
    carpet.update(4.1, 1 / 30, 0);
    expect(carpet.active).toBe(false);
    carpet.dispose();
  });
});
