import * as THREE from "three";
import type { Tile } from "@/components/buddy/flight";
import { createBlockGeometry } from "@/components/landing/arcade/stage/blockGeometry";
import { FLAG_ICONS } from "@/components/pixel/top-icons";
import { LANGUAGE_LOOKS } from "../glyphs";

/** Every picture is as big as a flag: 18 x 12 pixels. */
const COLS = 18;
const ROWS = 12;
const INK = "#0b0e1a";

/** The most blocks a floor is made of. */
const MOST = 1400;
/** Rows past the end of the screen, for when the waves dip there. */
const SPARE = 5;

const FOV = 30;
/** How steeply the finished floor is seen: like the lists' hills. */
export const FLOOR_PITCH = 0.67;
/** Bit's place on it, down from the top of the screen. */
export const FLOOR_Y = 0.69;

/** Seconds until the last block sets off, and each one's way. */
const SPREAD = 0.24;
const TRIP = 0.46;
/** The same for falling. */
const CRUMBLE = 0.34;
const FALL = 0.62;

interface Pixel {
  color: string;
  /** Lies deeper: a language's syntax is cut into its floor. */
  sunk: boolean;
}

/** What the list at `href` looks like in 18 x 12 pixels, row by row. */
export function pictureOf(href: string): Pixel[] | null {
  const slug = href.split("/").pop() ?? "";
  const pixels = (read: (x: number, y: number) => Pixel) =>
    Array.from({ length: COLS * ROWS }, (_, i) =>
      read(i % COLS, Math.floor(i / COLS))
    );
  if (href.startsWith("/top/country/")) {
    const flag = FLAG_ICONS[slug as keyof typeof FLAG_ICONS];
    if (!flag) return null;
    const palette: Record<string, string> = flag.palette;
    return pixels((x, y) => ({
      color: palette[flag.rows[y]?.[x]] ?? INK,
      sunk: false,
    }));
  }
  const look = LANGUAGE_LOOKS[slug as keyof typeof LANGUAGE_LOOKS];
  if (!look) return null;
  const left = Math.floor((COLS - look.glyph[0].length) / 2);
  const top = Math.floor((ROWS - look.glyph.length) / 2);
  return pixels((x, y) => {
    const ink = look.glyph[y - top]?.[x - left] === "#";
    return { color: ink ? INK : look.color, sunk: ink };
  });
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => t * t * (3 - 2 * t);
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** Cloth in the wind: its height at a block, in blocks. */
const wind = (x: number, y: number, now: number) =>
  Math.sin(x * 0.34 + y * 0.12 - now * 2.6) * 0.42 +
  Math.sin(x * 0.15 - y * 0.27 + now * 1.7) * 0.34;

interface Block {
  col: number;
  row: number;
  sunk: boolean;
  /** On its tile, from the top left corner, 0 to 1. */
  u: number;
  v: number;
  /** Blocks from the same place on the tile lie behind each other there. */
  layer: number;
  delay: number;
  chance: number;
}

/**
 * The way from a tile to its list: the tile's pixels fly up as blocks and
 * settle as a floor that fills the screen, wave under Bit's feet for as long
 * as the list takes, and drop away once it's there.
 */
export function createCarpet(random: () => number) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 10);
  const key = new THREE.DirectionalLight("#fff4e6", 2.6);
  key.position.set(-6, 10, 9);
  const rim = new THREE.DirectionalLight("#7fd4ff", 1.1);
  rim.position.set(9, 5, -6);
  scene.add(key, rim, new THREE.HemisphereLight("#dfe8ff", "#2b2450", 1.5));

  const geometry = createBlockGeometry(1, 1, 1, 1, 0.045);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.5 });
  const mesh = new THREE.InstancedMesh(geometry, material, MOST);
  mesh.frustumCulled = false;
  mesh.setColorAt(0, new THREE.Color("#fff"));
  // One for a start, so drawing it once gets everything ready.
  mesh.count = 1;
  // Closes the seams between the blocks.
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false })
  );
  ground.renderOrder = -1;
  scene.add(ground, mesh);
  const fog = new THREE.Fog("#05070f", 1, 2);
  scene.fog = fog;

  let blocks: Block[] = [];
  let picture: Pixel[] = [];
  let source: Tile = {
    x: 0,
    y: 0,
    right: { x: 1, y: 0 },
    up: { x: 0, y: -1 },
  };
  let width = 1;
  let height = 1;
  /** Edge of a block, in pixels, and the floor's near end. */
  let cell = 1;
  let near = 0;
  let rows = ROWS;
  /** Blocks along a pixel of the picture. */
  let fine = 1;
  let begun = -1;
  let fallen = -1;
  let rolled = 0;
  let pace = 0;
  let struck = -9;

  const far = new THREE.Vector3(
    0,
    Math.sin(FLOOR_PITCH),
    -Math.cos(FLOOR_PITCH)
  );
  const up = new THREE.Vector3(0, Math.cos(FLOOR_PITCH), Math.sin(FLOOR_PITCH));
  const start = new THREE.Vector3();
  const place = new THREE.Vector3();
  const size = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const slant = new THREE.Quaternion();
  const tumble = new THREE.Quaternion();
  const tilt = new THREE.Euler();
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const middle = () => height * (0.5 - FLOOR_Y);

  /** How much floor the screen shows, and the blocks that takes. */
  const measure = () => {
    const eye = height / 2 / Math.tan((FOV * Math.PI) / 360);
    camera.aspect = width / height;
    camera.position.z = eye;
    camera.near = eye * 0.04;
    camera.far = eye * 6;
    camera.updateProjectionMatrix();
    const edge = (screenY: number) =>
      (eye * (screenY - middle())) / (far.y * eye + far.z * screenY);
    const end = edge(height / 2);
    near = edge(-height / 2);
    const across = width * (1.05 - (end * far.z) / eye);
    // Wide screens show the picture once; on tall ones it repeats, because it
    // would be cut off left and right.
    if (width > height * 1.25) {
      fine = 2;
      rows = ROWS * fine + SPARE - 2;
      cell = Math.max(across / COLS / fine, (end - near) / (rows - SPARE));
    } else {
      fine = 1;
      cell = across / COLS;
      rows = ROWS * Math.ceil(((end - near) / cell + SPARE) / ROWS);
    }
    near -= cell;
    fog.near = eye * 1.02;
    fog.far = eye * 2.7;
  };

  const build = () => {
    const cols = COLS * fine;
    const once = ROWS * fine;
    const reach = Math.hypot(width, height);
    blocks = [];
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols && blocks.length < MOST; col++) {
        // Shown once, its last row goes on past the end of the screen.
        const beyond = fine > 1 ? Math.max(0, row - once + 1) : 0;
        const down = beyond ? 0 : once - 1 - (row % once);
        const pixel =
          picture[Math.floor(down / fine) * COLS + Math.floor(col / fine)];
        const x = (col - (cols - 1) / 2) * cell;
        const y = middle() + (near + row * cell) * far.y;
        const away = Math.hypot(
          x + width / 2 - source.x,
          y - height / 2 + source.y
        );
        mesh.setColorAt(
          blocks.length,
          color.set(pixel.color).multiplyScalar(0.94 + random() * 0.12)
        );
        blocks.push({
          col,
          row,
          sunk: pixel.sunk,
          u: (col + 0.5) / cols,
          v: (down + 0.5) / once,
          layer: beyond || Math.floor(row / once),
          delay: clamp01(away / reach) * (SPREAD - 0.05) + random() * 0.05,
          chance: random(),
        });
      }
    mesh.count = blocks.length;
    mesh.instanceColor!.needsUpdate = true;
    color.set(picture[0].color);
    fog.color.copy(color).multiplyScalar(0.07);
    (ground.material as THREE.MeshBasicMaterial).color
      .copy(color)
      .multiplyScalar(0.12);
  };

  return {
    scene,
    camera,
    resize(w: number, h: number) {
      if (w === width && h === height) return;
      width = w;
      height = h;
      measure();
      if (begun >= 0) build();
    },
    /** The picture comes off `from`. */
    lift(next: Pixel[], from: Tile, now: number) {
      picture = next;
      source = from;
      begun = now;
      fallen = -1;
      rolled = 0;
      pace = 0;
      struck = -9;
      measure();
      build();
    },
    /** Bit has come down on it: a ring runs out through the blocks. */
    strike(now: number) {
      struck = now;
    },
    /** It drops away, from under Bit's feet outwards. */
    fall(now: number) {
      if (begun >= 0 && fallen < 0) fallen = now;
    },
    /** Nothing of the page shows through any more. */
    covers: (now: number) =>
      begun >= 0 && fallen < 0 && now - begun > SPREAD + TRIP,
    get active() {
      return begun >= 0;
    },
    clear() {
      begun = -1;
      mesh.count = 0;
      ground.visible = false;
    },
    /** `speed`: how fast it runs under him, in blocks a second. */
    update(now: number, dt: number, speed: number) {
      if (begun < 0) return;
      const since = now - begun;
      const falling = fallen < 0 ? -1 : now - fallen;
      if (falling > CRUMBLE + FALL) {
        this.clear();
        return;
      }
      pace += (speed - pace) * (1 - Math.exp(-5 * dt));
      rolled += pace * dt;
      const base = middle();
      const ring = now - struck;
      const cols = COLS * fine;
      const reach = Math.hypot(cols, rows);
      const { lerp } = THREE.MathUtils;
      const { right, up: back } = source;
      const wide = Math.hypot(right.x, right.y);
      const deep = Math.hypot(back.x, back.y);
      const askew = -Math.atan2(right.y, right.x);

      blocks.forEach((block, i) => {
        const p = clamp01((since - block.delay) / TRIP);
        const there = 1 - Math.pow(1 - p, 3);
        const x = (block.col - (cols - 1) / 2) * cell;
        const along = near + ((block.row + rolled) % rows) * cell;
        const away = Math.hypot(x, along) / cell;

        // Calmer under his feet.
        const calm = 1 - Math.exp(-(away * away) / 30);
        const across = x / cell;
        const depth = along / cell;
        let lift = wind(across, depth, now) * calm;
        if (ring < 1.1)
          lift +=
            Math.exp(-(((away - ring * 26) / 2.2) ** 2)) *
            (1 - ring / 1.1) *
            1.5;
        if (block.sunk) lift -= 0.5;

        place
          .set(x, base, 0)
          .addScaledVector(far, along)
          .addScaledVector(up, (lift - 0.7) * cell);
        size.set(cell * 0.985, cell * 1.4, cell * 0.985);
        turn.setFromAxisAngle(X, FLOOR_PITCH);
        tumble.setFromEuler(
          tilt.set(
            (wind(across, depth + 1, now) - wind(across, depth, now)) * calm,
            0,
            (wind(across + 1, depth, now) - wind(across, depth, now)) * calm
          )
        );

        if (p < 1) {
          const u = block.u - 0.5;
          const v = 0.5 - block.v;
          start.set(
            source.x - width / 2 + u * right.x + v * back.x,
            height / 2 - source.y - u * right.y - v * back.y,
            -block.layer
          );
          const arc = Math.sin(p * Math.PI) * height;
          place.lerpVectors(start, place, there);
          place.z += arc * (0.16 + block.chance * 0.3);
          place.y += arc * 0.1 * block.chance;
          size.x = lerp(wide / cols, size.x, there);
          size.y = lerp(wide / cols / 2, size.y, there);
          size.z = lerp(deep / ROWS / fine, size.z, there);
          // Facing the viewer at first, as the tile does.
          turn.setFromAxisAngle(X, lerp(Math.PI / 2, FLOOR_PITCH, there));
          turn.premultiply(slant.setFromAxisAngle(Z, askew * (1 - there)));
          const over = block.chance > 0.5 ? Math.PI * 2 : Math.PI * -2;
          tumble.setFromAxisAngle(X, smooth(p) * over);
        }

        if (falling >= 0) {
          const own =
            falling -
            Math.min(1, (away / reach) * 1.5) * (CRUMBLE - 0.07) -
            block.chance * 0.07;
          if (own > 0) {
            place.addScaledVector(up, -3.4 * height * own * own);
            tumble.setFromAxisAngle(X, own * (3 + block.chance * 7));
            size.multiplyScalar(1 - smooth(clamp01((own - 0.16) / 0.36)));
          }
        }
        turn.multiply(tumble);
        mesh.setMatrixAt(i, matrix.compose(place, turn, size));
      });
      mesh.instanceMatrix.needsUpdate = true;

      const closed = clamp01((since - SPREAD - TRIP * 0.55) / 0.12);
      const open = falling < 0 ? 1 : 1 - clamp01(falling / 0.1);
      (ground.material as THREE.MeshBasicMaterial).opacity = closed * open;
      ground.visible = closed * open > 0;
      ground.position
        .set(0, base, 0)
        .addScaledVector(far, near + (rows * cell) / 2)
        .addScaledVector(up, -cell * 1.6);
      ground.rotation.x = FLOOR_PITCH - Math.PI / 2;
      ground.scale.set(cols * cell * 1.3, rows * cell * 1.3, 1);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.dispose();
      ground.geometry.dispose();
      (ground.material as THREE.Material).dispose();
    },
  };
}
