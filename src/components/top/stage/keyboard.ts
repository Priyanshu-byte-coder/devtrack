import * as THREE from "three";
import { bitIsOut, hostBit } from "@/components/buddy/flight";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { FLOOR } from "@/components/landing/arcade/stage/world";
import {
  FLAG_ICONS,
  LANGUAGE_ICONS,
  type PixelGlyphData,
} from "@/components/pixel/top-icons";
import { flagColors } from "../flags";
import { LANGUAGE_LOOKS } from "../glyphs";
import { sightOf, tileOf } from "./sight";
import { createLabel } from "./sign";

export interface KeyboardData {
  languages: Array<{ slug: keyof typeof LANGUAGE_ICONS; name: string }>;
  countries: Array<{ slug: keyof typeof FLAG_ICONS; name: string }>;
}

interface Key {
  name: string;
  href: string;
  color: string;
  icon: PixelGlyphData;
  /** A flag covers its whole cap; a logo sits on a dark one. */
  flag: boolean;
  x: number;
  z: number;
  width: number;
}

/** Caps are 14 blocks deep, with 2 between them. */
const DEPTH = 14;
const GAP = 2;
const LANGUAGE_WIDTH = 14;
const FLAG_WIDTH = 20;
/** Seconds Bit spends on each key, and the part of it he's in the air. */
const STAY = 1.5;
const AIR = 0.42;

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

const brightness = (hex: string) => {
  const { r, g, b } = new THREE.Color(hex);
  return 0.21 * r + 0.72 * g + 0.07 * b;
};

/** Rows from the back: flags, two rows of languages, then more flags. */
function layKeys({ languages, countries }: KeyboardData): Key[] {
  const keys: Key[] = [];
  const row = (
    items: Array<Omit<Key, "x" | "z" | "width">>,
    width: number,
    z: number,
    shift: number
  ) =>
    items.forEach((item, i) =>
      keys.push({
        ...item,
        width,
        x: shift + i * (width + GAP),
        z: z * (DEPTH + GAP),
      })
    );
  const flags = countries.map((c) => ({
    name: c.name,
    href: `/top/country/${c.slug}`,
    color: flagColors(c.slug)[0],
    icon: FLAG_ICONS[c.slug],
    flag: true,
  }));
  const logos = languages.map((l) => ({
    name: l.name,
    href: `/top/${l.slug}`,
    color: LANGUAGE_LOOKS[l.slug].color,
    icon: LANGUAGE_ICONS[l.slug],
    flag: false,
  }));
  const half = Math.ceil(logos.length / 2);
  const line = Math.ceil(flags.length / 3);
  row(flags.slice(line * 2), FLAG_WIDTH, -1, 7);
  row(logos.slice(0, half), LANGUAGE_WIDTH, 0, 0);
  row(logos.slice(half), LANGUAGE_WIDTH, 1, 5);
  row(flags.slice(0, line), FLAG_WIDTH, 2, -4);
  row(flags.slice(line, line * 2), FLAG_WIDTH, 3, 2);
  return keys;
}

/**
 * Every cap in one mesh. The keys' travel and light are uniforms, so twelve
 * thousand blocks cost nothing to move.
 */
function createCaps(keys: Key[]) {
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const spots: Array<{ x: number; y: number; z: number; key: number }> = [];
  const colors: THREE.Color[] = [];
  const powers: number[] = [];
  keys.forEach((key, k) => {
    const { rows, palette } = key.icon;
    const left = Math.floor((key.width - rows[0].length) / 2);
    const top = Math.floor((DEPTH - rows.length) / 2);
    for (let x = 0; x < key.width; x++)
      for (let z = 0; z < DEPTH; z++) {
        const edge = Math.min(x, z, key.width - 1 - x, DEPTH - 1 - z);
        // Rounded off, like a real cap.
        if (edge === 0 && (x === 0 || x === key.width - 1))
          if (z === 0 || z === DEPTH - 1) continue;
        const pixel = palette[rows[z - top]?.[x - left]];
        color.set(pixel ?? key.color);
        // Navy and black need help to show up as light.
        const { h, s, l } = color.getHSL({ h: 0, s: 0, l: 0 });
        if (pixel) color.setHSL(h, s, Math.max(l, 0.2));
        spots.push({
          x: key.x + x,
          y: edge === 0 ? -0.55 : pixel && !key.flag ? 0.3 : 0,
          z: key.z + z,
          key: k,
        });
        colors.push(color.clone());
        powers.push(pixel ? (l > 0.8 ? 0.34 : 0.5) : 0.03);
      }
  });

  const geometry = new THREE.BoxGeometry(0.92, 4, 0.92);
  geometry.translate(0, -2, 0);
  const attribute = (values: number[]) =>
    new THREE.InstancedBufferAttribute(new Float32Array(values), 1);
  geometry.setAttribute("key", attribute(spots.map((s) => s.key)));
  geometry.setAttribute("power", attribute(powers));
  const uniforms = {
    press: { value: new Float32Array(keys.length) },
    lit: { value: new Float32Array(keys.length) },
  };
  // Matt: from this high up, glossy tops would mirror the light at the camera.
  const material = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  // max(): multisampling can hand a sliver a negative depth, and exp() of that
  // floods the bloom with white.
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float key, power;
        uniform float press[${keys.length}], lit[${keys.length}];
        varying float vGlow, vTop, vDown;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        int k = int(key + .5);
        transformed.y -= press[k];
        vGlow = power + lit[k] * (.24 + power * .5);
        vTop = step(.5, normal.y); vDown = -position.y;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying float vGlow, vTop, vDown;"
      )
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb *= .1;"
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb
          * mix(.02 + vGlow * .34 * exp(-max(vDown, 0.) * .9), .05 + vGlow * 1.5, vTop);`
      );
  };
  const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
  spots.forEach(({ x, y, z }, i) => {
    mesh.setMatrixAt(i, matrix.makeTranslation(x, y, z));
    mesh.setColorAt(i, colors[i]);
  });
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/**
 * The hub's object: a keyboard the size of a stadium, with one key for every
 * list on the page. Bit hops across it and names each key he lands on. Point
 * at a key to light it; press it to open its list.
 */
export const createKeyboard: CreateProp<KeyboardData> = (
  { canvas, random, reduced, onClick },
  data
) => {
  const object = new THREE.Group();
  const keys = layKeys(data);
  const caps = createCaps(keys);
  object.add(caps.mesh);

  const bit = createBit(random);
  object.add(bit.root);
  const bitLabel = createLabel(canvas);
  const hoverLabel = createLabel(canvas);

  // Keys that are in view whatever the screen's width.
  const at = (href: string) => keys.findIndex((key) => key.href === href);
  const route = [
    "/top/javascript",
    "/top/typescript",
    "/top/python",
    "/top/kotlin",
    "/top/country/united-states",
    "/top/ruby",
    "/top/java",
    "/top/python",
    "/top/typescript",
    "/top/ruby",
    "/top/country/india",
  ]
    .map(at)
    .filter((k) => k >= 0);

  const state = keys.map((key) => ({
    delay: 0.25 + (key.x + key.z * 0.6) / 150 + random() * 0.25,
    press: 0,
    lit: 0,
    // Yellow and white keys would glare at full light.
    dim: 1 - 0.62 * brightness(key.color),
  }));

  let view: THREE.PerspectiveCamera | null = null;
  let wide = true;
  const raycaster = new THREE.Raycaster();
  const spot = new THREE.Vector2();
  const plane = new THREE.Plane();
  const up = new THREE.Vector3(0, 1, 0);
  const hit = new THREE.Vector3();
  const keyAt = (x: number, y: number) => {
    if (!view) return -1;
    raycaster.setFromCamera(spot.set(x, y), view);
    plane.setFromNormalAndCoplanarPoint(up, object.position);
    if (!raycaster.ray.intersectPlane(plane, hit)) return -1;
    object.worldToLocal(hit);
    return keys.findIndex(
      (key) =>
        hit.x > key.x - 0.5 &&
        hit.x < key.x + key.width - 0.5 &&
        hit.z > key.z - 0.5 &&
        hit.z < key.z + DEPTH - 0.5
    );
  };
  const push = (k: number) => {
    state[k].press = 2;
    state[k].lit = 1.2;
  };
  onClick((x, y) => {
    const k = keyAt(x, y);
    if (k < 0) return;
    push(k);
    // The page's own link, so it opens as any other click would.
    const link = document.querySelector<HTMLAnchorElement>(
      `main a[href="${keys[k].href}"]`
    );
    setTimeout(() => link?.click(), 220);
  });

  const lastPointer = new THREE.Vector2();
  let hovered = -1;
  let typed = 0;
  let stop = -1;
  /** He has been away, and comes back on his own feet. */
  let met = false;
  const target = new THREE.Vector3();
  const middle = (key: Key) => ({
    x: key.x + (key.width - 1) / 2,
    z: key.z + DEPTH * 0.62,
  });

  // He can leave the board, for the page's buttons and lists (guide.ts).
  const stand = new THREE.Object3D();
  object.add(stand);
  const leaveBoard = hostBit({
    sight: () => view && sightOf(bit.root, view, canvas),
    key(href) {
      const k = at(href);
      if (!view || k < 0) return null;
      const key = keys[k];
      const { x, z } = middle(key);
      stand.position.set(x, 0.2, z);
      stand.rotation.y = -object.rotation.y;
      stand.scale.setScalar((wide ? 10 : 13) / BIT_HEIGHT);
      return {
        ...sightOf(stand, view, canvas),
        tile: tileOf(
          object,
          [x, 0.2, key.z + (DEPTH - 1) / 2],
          // A flag has an edge around it; a language is the whole key.
          key.flag ? [18, 12] : [key.width, DEPTH],
          view,
          canvas
        ),
      };
    },
  });

  return {
    object,
    haze: ["#2a1b6e", "#14306e"],
    layout(area) {
      wide = area.wide;
      const scale = wide ? 0.25 : 0.2;
      object.scale.setScalar(scale);
      object.rotation.y = wide ? 0.42 : 0.3;
      object.position.set(
        wide ? area.halfW * 0.16 : -area.halfW * 1.5,
        FLOOR + 5.4 * scale,
        wide ? -2.4 : -1.5
      );
    },
    aim(camera, { pointer }) {
      view = camera;
      camera.position.set(pointer.x * 0.5, 17 + pointer.y * 0.5, 18.5);
      camera.lookAt(target.set(0, FLOOR, wide ? 0.6 : 0));
    },
    update({ t, dt, age, pointer }) {
      if (lastPointer.distanceTo(pointer as THREE.Vector2) > 0.002) {
        lastPointer.copy(pointer);
        hovered = keyAt(pointer.x, pointer.y);
      }

      // Somebody is typing.
      if (t - typed > 0.34 && age > 2) {
        typed = t;
        const k = Math.floor(Math.random() * keys.length);
        state[k].press = 1.1;
        state[k].lit = 0.9;
      }

      const beat = reduced ? 0 : Math.max(0, age - 2.2) / STAY;
      const step = Math.floor(beat);
      const from = route[step % route.length];
      const to = route[(step + 1) % route.length];
      const flight = clamp01((beat % 1) * (1 / AIR) - (1 / AIR - 1));
      const gone = bitIsOut();
      if (step !== stop && age > 2) {
        stop = step;
        if (!gone) push(from);
      }

      const wave = reduced ? 0 : ((t * 34) % 330) - 60;
      state.forEach((s, k) => {
        const key = keys[k];
        const on = k === hovered || (k === from && flight === 0 && !gone);
        const held = on ? 0.9 : 0;
        s.press += (held - s.press) * (1 - Math.exp(-9 * dt));
        s.lit += ((on ? 0.8 : 0) - s.lit) * (1 - Math.exp(-3.4 * dt));
        const sweep = Math.exp(-((key.x + key.z - wave) ** 2) / 260) * 0.45;
        const rise = easeOut(clamp01((age - s.delay) / 0.8));
        caps.uniforms.press.value[k] = s.press + (1 - rise) * 9;
        caps.uniforms.lit.value[k] =
          (s.lit + sweep) * s.dim + (1 - rise) * 0.6 * clamp01(age * 3);
      });

      // Bit lands on a key, says its name, and jumps to the next one.
      const a = middle(keys[from]);
      const b = middle(keys[to]);
      const hop = Math.sin(flight * Math.PI);
      met ||= gone;
      const landed = met ? 1 : easeOut(clamp01((age - 1.5) / 0.6));
      const size = (wide ? 10 : 13) / BIT_HEIGHT;
      bit.root.visible = !gone;
      bit.root.scale.setScalar(size * Math.min(1, landed * 3) || 0.001);
      bit.root.position.set(
        a.x + (b.x - a.x) * flight,
        0.2 - state[from].press * (1 - flight) + hop * 9 + (1 - landed) * 40,
        a.z + (b.z - a.z) * flight
      );
      const heading = Math.atan2(b.x - a.x, b.z - a.z);
      const facing = -object.rotation.y + pointer.x * 0.3;
      const turn = flight > 0 ? heading : facing;
      bit.root.rotation.y +=
        (turn - bit.root.rotation.y) * (reduced ? 1 : 1 - Math.exp(-12 * dt));
      bit.armL.rotation.z = -0.15 - hop * 2.5;
      bit.armR.rotation.z = 0.15 + hop * 2.5;
      bit.legL.rotation.x = -hop * 0.9;
      bit.legR.rotation.x = hop * 0.7;
      const shut = t > 0 && t % 3.7 < 0.12;
      bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));

      if (!view) return;
      object.updateWorldMatrix(true, false);
      const label = (k: number, height: number) => {
        const { x, z } = middle(keys[k]);
        return [
          keys[k].name,
          keys[k].color,
          [x, height, z] as [number, number, number],
          object,
          view!,
        ] as const;
      };
      const standing = flight < 0.12 && landed === 1 && !gone;
      if (standing) bitLabel.show(...label(from, wide ? 11.5 : 14.5));
      else bitLabel.hide();
      if (hovered >= 0 && !(standing && hovered === from))
        hoverLabel.show(...label(hovered, 4));
      else hoverLabel.hide();
    },
    dispose() {
      leaveBoard();
      bitLabel.remove();
      hoverLabel.remove();
    },
  };
};
