import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { BLOCKS } from "@/components/landing/arcade/stage/formations";
import {
  createTapeMaker,
  type Tape,
} from "@/components/landing/arcade/stage/tape";
import {
  FLOOR,
  createBackdrop,
  createBlocks,
  createFloor,
  gradeShader,
} from "@/components/landing/arcade/stage/world";

/**
 * The podium: the landing's 365 blocks build a tower each for 2nd, 1st and 3rd
 * place under three lamps, the cards open over them, and first place gets a
 * crown. The cards themselves are HTML (Podium.tsx); this says where they go.
 */

/** Where a card goes, in pixels from the top left of the hero. */
export interface CardBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 0, 1 and 2 when the card of 1st, 2nd or 3rd place opens. */
export type Cue = 0 | 1 | 2 | "gold";

export interface PodiumStage {
  /** Lights the lamp over one tower, or none for -1. */
  pick(index: number): void;
  /** Puts out the light of a card that closes, or back on. */
  card(index: number, on: boolean): void;
  /** Bit jumps, and says something if given a line. */
  cheer(line?: string): void;
  /** Gets the opening over with. */
  hurry(): void;
  /** What the tape round the towers says from now on. */
  print(text: string): void;
  dispose(): void;
}

export interface PodiumOptions {
  hero: HTMLElement;
  canvas: HTMLCanvasElement;
  bubble: HTMLElement;
  bitButton: HTMLButtonElement;
  /** What the tape says. */
  tape: string;
  /** Coming back to the page: the towers already stand. */
  late: boolean;
  onMove: (boxes: CardBox[]) => void;
  onCue: (cue: Cue) => void;
}

const FOV = 32;
const CAMERA_Z = 14;
/** Half the visible height at z = 0, where the towers stand. */
const HALF_H = CAMERA_Z * Math.tan((FOV * Math.PI) / 360);

// Seconds into the opening. Three numbers are for 1st, 2nd and 3rd place.
const LAMPS = [0.5, 0.2, 0.8];
const RISE = [1.45, 1.05, 1.2];
const OPEN = [3.05, 2.65, 2.3];
const GOLD = 3.6;
const END = 6;
const LATE = 2;

/** Medal colours in the landing's palette, with the light on their numbers. */
export const TOWERS = [
  { color: "#ffb81f", digit: "#fff1c9", rows: 10 },
  { color: "#19c8ff", digit: "#e3f8ff", rows: 8 },
  { color: "#ff6d14", digit: "#ffe2cf", rows: 7 },
];
const DIGITS = [
  ["010", "110", "010", "010", "111"],
  ["111", "001", "111", "100", "111"],
  ["111", "001", "111", "001", "111"],
];
const CROWN = ["#..#..#", "##.#.##", "#######", "#o#o#o#", "#######"];
const CONFETTI = ["#ffbe2e", "#22d8ff", "#2fdc6c", "#ff6a10", "#b061ff"];

const CLICK_LINES = [
  "Careful, that's a podium.",
  "First place is one good week away.",
  "Reviews count too, you know.",
  "Again? Go open a PR.",
];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (t: number) => {
  const c = clamp(t);
  return c * c * (3 - 2 * c);
};
/** Frame-rate independent easing toward a target. */
const damp = (from: number, to: number, rate: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-rate * dt));
/** An old lamp strikes: it flashes, fails, flashes, and stays on. */
const strike = (t: number) =>
  t < 0
    ? 0
    : t < 0.05
      ? 1.6
      : t < 0.12
        ? 0.1
        : t < 0.17
          ? 1.2
          : t < 0.25
            ? 0.3
            : 1 + 0.6 * Math.exp((0.25 - t) * 5);

function seededRandom(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Where a block belongs once it leaves the dust: in blocks, from the middle of
    its tower's foot or of the crown. */
interface Spot {
  tower: number;
  crown: boolean;
  x: number;
  y: number;
  z: number;
  color: string;
  glow: number;
  /** 0..1, from the ground up. */
  order: number;
}

interface Block {
  spot: Spot | null;
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  color: THREE.Color;
  size: number;
  glow: number;
  r: [number, number, number, number];
  placed: boolean;
}

/** Every block that can be seen of the three towers, then the crown. */
function spots(): Spot[] {
  const all: Spot[] = [];
  TOWERS.forEach(({ color, digit, rows }, tower) => {
    const foot = rows - 6; // near the top, clear of the tape
    for (let y = 0; y < rows; y++)
      for (let x = -2; x <= 2; x++)
        for (let z = 0; z > -3; z--) {
          if (z < 0 && Math.abs(x) < 2 && y < rows - 1) continue;
          const lit = z === 0 && DIGITS[tower][foot + 4 - y]?.[x + 1] === "1";
          all.push({
            tower,
            crown: false,
            x,
            y,
            z,
            color: lit ? digit : color,
            glow: lit ? 0.12 : y === rows - 1 ? 0.6 : 0.14,
            order: y / rows,
          });
        }
  });
  CROWN.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch !== ".")
        all.push({
          tower: 0,
          crown: true,
          x: x - 3,
          y: 2 - y,
          z: 0,
          color: ch === "o" ? "#ff4f6d" : "#ffc93d",
          glow: ch === "o" ? 0.9 : 0.4,
          order: x / 7,
        });
    })
  );
  return all;
}

/** A lamp's beam on an upright pane: soft edges, rays, drifting smoke. */
function createBeam(color: string) {
  const uniforms = {
    tint: { value: new THREE.Color(color) },
    power: { value: 0 },
    time: { value: 0 },
    seed: { value: 0 },
  };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms,
      vertexShader: /* glsl */ `
        varying vec2 p;
        void main() { p = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: /* glsl */ `
        varying vec2 p; uniform vec3 tint; uniform float power, time, seed;
        float h(vec2 q) { return fract(sin(dot(q, vec2(41.3, 289.1))) * 43758.5); }
        float n(vec2 q) {
          vec2 i = floor(q), f = fract(q); f = f * f * (3. - 2. * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          float along = 1. - p.y;
          float u = (p.x - .5) * 2. / mix(.2, 1., along);
          float rays = .55 + .9 * n(vec2(u * 5. + seed * 7., time * .15));
          float smoke = .5 + n(vec2(p.x * 5. + seed, p.y * 6. + time * .25)) * .9;
          float body = smoothstep(1., .1, abs(u)) * exp(-along * 1.9);
          vec2 off = vec2(u * .2, along * 5.);
          float flare = exp(-dot(off, off) * 26.) * 1.3;
          gl_FragColor = vec4(tint * power * (body * rays * smoke * .55 + flare) * smoothstep(1., .75, along), 1.);
        }`,
    })
  );
  mesh.renderOrder = 5;
  return { mesh, uniforms };
}

export function mountPodium({
  hero,
  canvas,
  bubble,
  bitButton,
  tape,
  late,
  onMove,
  onCue,
}: PodiumOptions): PodiumStage {
  const abort = new AbortController();
  const on = { signal: abort.signal, passive: true } as const;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const random = seededRandom(11);

  /* ---------------------------------------------------------- renderer */
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    // Software rendering would crawl: the page shows its flat podium then.
    failIfMajorPerformanceCaveat: true,
    powerPreference: "high-performance",
  });
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  const light = /Intel|Iris|Mali|Adreno|PowerVR|Apple GPU|Vega|Basic/i.test(
    gpu
  );
  let ratio = 1;
  /** Below 1 once this browser turns out to be too slow (adapt). */
  let quality = 1;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 160);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = new RoomEnvironment();
  const environment = pmrem.fromScene(studio, 0.04);
  studio.dispose();
  pmrem.dispose();
  scene.environment = environment.texture;

  const key = new THREE.DirectionalLight("#fff4e6", 2.5);
  key.position.set(-4, 9, 11);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(light ? 1024 : 2048);
  Object.assign(key.shadow.camera, {
    left: -10,
    right: 10,
    top: 8,
    bottom: -8,
    near: 1,
    far: 34,
  });
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.03;
  const rimCyan = new THREE.DirectionalLight("#22d8ff", 2.2);
  rimCyan.position.set(-9, 3, -7);
  const rimOrange = new THREE.DirectionalLight("#ff6a1a", 3.4);
  rimOrange.position.set(9, 4, -6);

  const backdrop = createBackdrop();
  const floor = createFloor(light ? 384 : 768);
  const bit = createBit(random);
  const blocks = createBlocks(BLOCKS);
  const beams = TOWERS.map(({ color }) => createBeam(color));
  beams.forEach(({ uniforms }, i) => (uniforms.seed.value = i * 3.7));
  scene.add(
    key,
    rimCyan,
    rimOrange,
    backdrop.mesh,
    floor.mesh,
    bit.root,
    blocks.mesh,
    ...beams.map((beam) => beam.mesh)
  );

  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: light ? 2 : 4,
    })
  );
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.7, 1);
  const setBloomSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => setBloomSize(w / 2, h / 2); // blur needs no detail
  const grade = new ShaderPass(gradeShader);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(grade);

  // The towers get random blocks out of the dust; the rest stay dust.
  const wanted = spots();
  const order = Array.from({ length: BLOCKS }, (_, i) => i).sort(
    () => random() - 0.5
  );
  const units: Block[] = Array.from({ length: BLOCKS }, () => ({
    spot: null,
    p: new THREE.Vector3(
      (random() - 0.5) * 26,
      (random() - 0.3) * 12,
      -4 - random() * 14
    ),
    v: new THREE.Vector3(),
    q: new THREE.Quaternion(),
    color: new THREE.Color("#1b2540"),
    size: 0,
    glow: 0,
    r: [random(), random(), random(), random()],
    placed: false,
  }));
  wanted.forEach((spot, i) => (units[order[i]].spot = spot));

  const fontFamily = getComputedStyle(hero)
    .getPropertyValue("--font-game")
    .trim();
  let tapes = createTapeMaker(
    fontFamily || "monospace",
    renderer.capabilities.getMaxAnisotropy()
  );
  let text = tape;
  let ribbon: Tape | null = null;

  /* ------------------------------------------------------------ layout */
  let vw = 1;
  let vh = 1;
  let halfW = 6;
  let wide = true;
  /** Where the search beside the towers ends, in world units. */
  let copyEnd = -Infinity;
  /** Where the towers stand, how big a block is, and the cards' sizes. */
  let podium = {
    x: 0,
    apart: 2.45,
    block: 0.3,
    cards: [
      [2.3, 2.75],
      [2.08, 2.4],
      [2.08, 2.4],
    ],
    bit: { x: 5.6, y: FLOOR, scale: 0.12 },
  };

  const towerX = (i: number) => podium.x + [0, -1, 1][i] * podium.apart;
  const topOf = (i: number) => FLOOR + TOWERS[i].rows * podium.block;

  /** In low from the right, past the fronts, round the left tower, and away
      behind the cards. */
  const layTape = () => {
    const { x, apart, block } = podium;
    const k = wide ? 1 : 0.56;
    const right = halfW + 2.5;
    const reach = apart + block * 2.5 + 0.5 * k;
    // Round the left tower it keeps clear of the copy, closer in on a narrow
    // page. The curve swings about 0.4 out past its points.
    const side = x - apart - block * 2.5;
    const gap = Math.min(0.5 * k, Math.max(0.1, (side - copyEnd - 0.4) / 1.4));
    const old = ribbon;
    ribbon = tapes.make({
      text,
      background: "#ff6a10",
      ink: "#120500",
      width: 0.64 * k,
      speed: 0.7,
      lean: 0.1,
      wave: 0.04 * k,
      points: [
        [right + 1, FLOOR + 1.1 * k, -1.4],
        [x + reach + 0.9 * k, FLOOR + 0.56 * k, 0.5 * k],
        [x + apart * 0.6, FLOOR + 0.35 * k, 2 * k],
        [x - apart * 0.6, FLOOR + 0.38 * k, 2 * k],
        [side - gap, FLOOR + 0.9 * k, 0.8 * k],
        [side - gap * 1.4, FLOOR + 1.9 * k, -1.2 * k],
        [x - apart * 0.5, FLOOR + 3 * k, -2.6 * k],
        [x + apart * 0.7, FLOOR + 4 * k, -3 * k],
        [x + reach + 1.4 * k, FLOOR + 5 * k, -3 * k],
        [right + 3, FLOOR + 5.7 * k, -3],
      ],
    });
    if (old) {
      ribbon.userData.travel = old.userData.travel;
      scene.remove(old);
      old.geometry.dispose();
      old.material.dispose();
    }
    scene.add(ribbon);
  };

  /** As many pixels as the screen has, up to what the graphics card can take:
      a phone's small picture may be twice as fine as a desktop's. */
  const sharpen = () => {
    const most = Math.sqrt((light ? 1.25e6 : 2.8e6) / (vw * vh));
    ratio = quality * Math.min(devicePixelRatio || 1, 2, Math.max(1, most));
    renderer.setPixelRatio(ratio);
    renderer.setSize(vw, vh, false);
    composer.setPixelRatio(ratio);
  };

  const place = () => {
    vw = hero.clientWidth;
    vh = hero.clientHeight;
    if (!vw || !vh) return;
    const aspect = vw / vh;
    halfW = HALF_H * aspect;
    wide = aspect > 1.2;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    sharpen();
    composer.setSize(vw, vh);
    // On a narrow page the search is under the towers instead.
    const search =
      hero.parentElement?.querySelector<HTMLElement>("[data-beside]");
    copyEnd =
      search && search.offsetTop < vh
        ? (((search.offsetLeft + search.offsetWidth) / vw) * 2 - 1) * halfW
        : -Infinity;
    if (wide) {
      // Right of the copy, with room for Bit at the end.
      const k = Math.min(1, halfW / 6.4);
      podium = {
        x: halfW * 0.2,
        apart: 2.42 * k,
        block: 0.288 * k,
        cards: [
          [2.3 * k, 2.66 * k],
          [2.08 * k, 2.36 * k],
          [2.08 * k, 2.36 * k],
        ],
        bit: {
          // He stands nearer than the towers, so he shows further out.
          x: (Math.min(halfW - 0.95, halfW * 0.2 + 4.9 * k) * 12.3) / CAMERA_Z,
          y: FLOOR,
          scale: (1.6 * k) / BIT_HEIGHT,
        },
      };
    } else {
      // As wide as the page, unless that would be taller than it.
      const k = Math.min(halfW / 2.05, 1.46);
      podium = {
        x: 0,
        apart: 1.36 * k,
        block: 0.2 * k,
        cards: [
          [1.5 * k, 2 * k],
          [1.2 * k, 1.62 * k],
          [1.2 * k, 1.62 * k],
        ],
        bit: {
          // In the air over third place.
          x: Math.min(halfW - 0.55 * k, 1.55 * k),
          y: FLOOR + 3.22 * k,
          scale: (0.95 * k) / BIT_HEIGHT,
        },
      };
    }
    layTape();
  };

  /* ------------------------------------------------------------- state */
  let now = reduced ? 60 : late ? LATE : 0;
  let pace = 1;
  let picked = -1;
  let burstAt = -9;
  const open = [true, true, true];
  const lit = [0, 0, 0];
  const cues: Array<[number, Cue]> = [
    [OPEN[2], 2],
    [OPEN[1], 1],
    [OPEN[0], 0],
    [GOLD, "gold"],
  ];

  const mouse = new THREE.Vector2();
  const eased = new THREE.Vector2();
  const cursor = new THREE.Vector2(99, 99); // in world units, at z = 0
  hero.addEventListener(
    "pointermove",
    (e) => {
      const box = canvas.getBoundingClientRect();
      mouse.set(
        ((e.clientX - box.left) / vw) * 2 - 1,
        1 - ((e.clientY - box.top) / vh) * 2
      );
      if (e.pointerType === "mouse")
        cursor.set(mouse.x * halfW, mouse.y * HALF_H);
      wake();
    },
    on
  );
  hero.addEventListener(
    "pointerleave",
    () => {
      mouse.set(0, 0);
      cursor.set(99, 99);
    },
    on
  );

  let jumpAt = -9;
  let spin = 0;
  let spinTarget = 0;
  let clicks = 0;
  let saidUntil = 0;
  const cheer = (line?: string) => {
    jumpAt = now;
    spinTarget += Math.PI * 2;
    if (line) {
      bubble.textContent = line;
      saidUntil = now + 4.5;
    }
    wake();
  };
  bitButton.addEventListener(
    "click",
    () => cheer(CLICK_LINES[clicks++ % CLICK_LINES.length]),
    on
  );

  /* -------------------------------------------------------------- loop */
  const v = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const crownQ = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const matrix = new THREE.Matrix4();
  const size = new THREE.Vector3();
  const color = new THREE.Color();

  const moveBlocks = (t: number, dt: number) => {
    const { block } = podium;
    const steps = reduced ? 0 : Math.ceil(dt / 0.012);
    const h = dt / steps; // small fixed steps: same motion at any frame rate
    const ease = reduced ? Infinity : dt; // without motion, all at once
    const burst = now - burstAt;
    crownQ.setFromEuler(euler.set(0, Math.sin(t * 0.9) * 0.55, 0));
    const crownSize = (podium.cards[0][0] * 0.4) / 7;
    const crownY =
      topOf(0) +
      0.12 * (block / 0.3) +
      podium.cards[0][1] +
      crownSize * 4.2 +
      Math.sin(t * 1.4) * 0.04;

    units.forEach((u, i) => {
      const { spot } = u;
      const [r0, r1, r2, r3] = u.r;
      if (spot && !u.placed) {
        const start = spot.crown ? GOLD + 0.1 : RISE[spot.tower];
        if (now > start + spot.order * 0.62 + r1 * 0.12) {
          u.placed = true;
          if (now < END) {
            u.v.x += (r0 - 0.5) * 9;
            u.v.y += (r1 - 0.2) * 8;
            u.v.z += r2 * 8;
          }
        }
      }
      const built = spot && u.placed ? spot : null;
      // First place is announced: dust becomes confetti, and falls.
      const party = !built && !spot && burst > 0 && burst < 2.6;
      let stiff = 5;
      let drag = 2 * Math.sqrt(5);
      if (built) {
        stiff = 40 + r3 * 34;
        drag = 2 * Math.sqrt(stiff) * (reduced ? 1 : 0.8);
        if (built.crown)
          v.set(built.x, built.y, built.z)
            .multiplyScalar(crownSize)
            .applyQuaternion(crownQ)
            .add(size.set(towerX(0), crownY, 0.1));
        else
          v.set(
            towerX(built.tower) + built.x * block,
            FLOOR + (built.y + 0.5) * block,
            built.z * block
          );
        // Blocks shy away from the cursor.
        const dx = u.p.x - cursor.x;
        const dy = u.p.y - cursor.y;
        const near = 0.5 - (dx * dx + dy * dy);
        if (near > 0 && !built.crown && !reduced) {
          const push = near * 24 * Math.min(dt, 0.03);
          u.v.x += dx * push * 2;
          u.v.y += dy * push * 2;
          u.v.z += push * 5;
        }
      } else {
        const z = -3 - r2 * 13;
        const away = (CAMERA_Z - z) / CAMERA_Z;
        const drift = (r1 + t * 0.008 * (0.4 + r0)) % 1;
        const middle = wide ? podium.x : 0;
        v.set(
          (middle + (r3 - 0.5) * halfW * 1.7) * away +
            Math.sin(t * 0.15 + r0 * 20) * 0.4,
          (FLOOR + 0.3 + drift * 7.2) * away,
          z
        );
      }
      if (reduced) u.p.copy(v);
      for (let s = 0; s < steps; s++) {
        if (party) {
          u.v.y -= 5.5 * h;
          u.v.multiplyScalar(1 - 1.1 * h);
        } else {
          u.v.x += ((v.x - u.p.x) * stiff - u.v.x * drag) * h;
          u.v.y += ((v.y - u.p.y) * stiff - u.v.y * drag) * h;
          u.v.z += ((v.z - u.p.z) * stiff - u.v.z * drag) * h;
        }
        u.p.addScaledVector(u.v, h);
      }
      if (party && u.p.y < FLOOR + 0.05) {
        u.p.y = FLOOR + 0.05;
        u.v.set(u.v.x * 0.6, Math.abs(u.v.y) * 0.3, u.v.z * 0.6);
      }

      const speed = Math.min(1, u.v.length() * 0.12);
      if (built) q.copy(built.crown ? crownQ : q.identity());
      else
        q.setFromEuler(
          euler.set(
            t * (party ? 5 : 0.3) * r0 + r1 * 9,
            t * (party ? 4 : 0.25) + r2 * 9,
            0
          )
        );
      u.q.slerp(q, 1 - Math.exp(-(party ? 14 : 10 - speed * 6) * ease));
      const on = built && !built.crown ? lit[built.tower] : 0;
      const target = built
        ? built.crown
          ? crownSize * 0.94
          : block * 0.93
        : party
          ? 0.07 + r0 * 0.07
          : 0.04 + r0 * r1 * 0.2;
      u.size = damp(u.size, target, party ? 14 : 8, ease);
      u.glow = damp(
        u.glow,
        built ? built.glow + on * 0.22 : party ? 1.1 : 0.9,
        6,
        ease
      );
      const own = built
        ? built.color
        : party
          ? CONFETTI[i % CONFETTI.length]
          : r2 > 0.8
            ? "#ff7a1a"
            : r2 > 0.55
              ? "#22d8ff"
              : "#33508f";
      color.set(own);
      if (built) color.multiplyScalar(0.94 + r0 * 0.1);
      u.color.lerp(color, 1 - Math.exp(-(party ? 16 : 7) * ease));
      blocks.mesh.setMatrixAt(
        i,
        matrix.compose(u.p, u.q, size.setScalar(u.size))
      );
      blocks.mesh.setColorAt(i, u.color);
      blocks.glow.setX(i, u.glow);
    });
    blocks.mesh.instanceMatrix.needsUpdate = true;
    if (blocks.mesh.instanceColor) blocks.mesh.instanceColor.needsUpdate = true;
    blocks.glow.needsUpdate = true;
  };

  /** Drops in beside the podium, cheers for first place, and talks. */
  const moveBit = (t: number, dt: number) => {
    const { x, y, scale } = podium.bit;
    const fall = reduced ? 1 : clamp((now - 1.5) / 0.55);
    const landed = clamp((now - 2.05) / 0.35);
    const hop = Math.sin(landed * Math.PI) * 0.22 * (reduced ? 0 : 1);
    const jump = reduced ? 0 : Math.sin(clamp((now - jumpAt) / 0.7) * Math.PI);
    const aloft = wide ? 0 : 1;
    bit.root.position.set(
      x,
      y +
        0.02 +
        (1 - fall * fall) * 7 +
        hop +
        jump * scale * 6 +
        aloft * Math.sin(t * 1.1) * 0.05,
      wide ? 1.7 : 0.4
    );
    bit.root.scale.setScalar(scale);
    spin = damp(spin, spinTarget, 5, dt);
    const breathe = Math.sin(t * 1.6) * 0.04;
    // He looks up at the podium, and a little at you.
    bit.body.rotation.set(
      0,
      -0.62 + eased.x * 0.35 + (reduced ? 0 : spin) + Math.sin(t * 0.5) * 0.08,
      0
    );
    bit.body.position.y = 0.5;
    bit.legL.rotation.x =
      aloft * (0.25 + Math.sin(t * 1.3) * 0.16) - jump * 0.4;
    bit.legR.rotation.x =
      aloft * (Math.sin(t * 1.3 + 1.4) * 0.16 - 0.12) + jump * 0.5;
    bit.armL.rotation.set(0, 0, -(0.1 + breathe + aloft * 0.28 + jump * 2.4));
    bit.armR.rotation.set(0, 0, 0.1 + breathe + aloft * 0.5 + jump * 2.4);
    bit.head.rotation.set(
      -eased.y * 0.2 - 0.06 + Math.sin(t * 1.6) * 0.02,
      eased.x * 0.28,
      0
    );
    const blink = t % 3.7;
    const shut = !reduced && (blink < 0.12 || (blink > 0.28 && blink < 0.38));
    bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    bit.mouth.scale.set(1 - jump * 0.2, 1 + jump * 2.2, 1);

    // Where he shows, for his button and his bubble.
    v.set(x, y, bit.root.position.z).project(camera);
    const left = (v.x * 0.5 + 0.5) * vw;
    const feet = (0.5 - v.y * 0.5) * vh;
    v.set(x, y + BIT_HEIGHT * scale, bit.root.position.z).project(camera);
    const h = feet - (0.5 - v.y * 0.5) * vh;
    const w = (h * 9) / BIT_HEIGHT;
    bitButton.style.width = `${w}px`;
    bitButton.style.height = `${h}px`;
    bitButton.style.transform = `translate(${left - w / 2}px, ${feet - h}px)`;
    // His own line stays up on a wide page; anything else for a moment.
    const own = hero.dataset.line ?? "";
    if (now > saidUntil && bubble.textContent !== own) bubble.textContent = own;
    bubble.classList.toggle(
      "is-on",
      now > GOLD + 1.1 && (now < saidUntil || (wide && own !== ""))
    );
    const inset = Math.max(12, vw - left - w * 0.75);
    if (wide) {
      // Beside the card of third place, not over it.
      v.set(towerX(2) + podium.cards[2][0] / 2, 0, 0.1).project(camera);
      const free = vw - inset - (v.x * 0.5 + 0.5) * vw - 14;
      bubble.style.maxWidth = `${Math.max(130, Math.min(230, free))}px`;
    }
    bubble.style.transform = `translate(${-inset}px, calc(${feet - h - 12}px - 100%))`;
  };

  /** The cards' places through the camera as it is now. */
  const moveCards = () => {
    const boxes = podium.cards.map(([w, h], i): CardBox => {
      const x = towerX(i);
      const foot = topOf(i) + 0.12 * (podium.block / 0.3);
      v.set(x - w / 2, foot + h, 0.1).project(camera);
      const left = (v.x * 0.5 + 0.5) * vw;
      const top = (0.5 - v.y * 0.5) * vh;
      v.set(x + w / 2, foot, 0.1).project(camera);
      return {
        x: left,
        y: top,
        width: (v.x * 0.5 + 0.5) * vw - left,
        height: (0.5 - v.y * 0.5) * vh - top,
      };
    });
    onMove(boxes);
  };

  /** Lowers the resolution when frames take too long. */
  let sampleTime = 0;
  let sampleFrames = 0;
  const adapt = (frame: number) => {
    if (now < 2.5 || frame > 1) return;
    sampleFrames++;
    sampleTime += frame;
    if (sampleTime < 1) return;
    if (sampleTime / sampleFrames > 0.027 && ratio > 0.65) {
      quality *= 0.82;
      sharpen();
    }
    sampleTime = sampleFrames = 0;
  };

  let frameId = 0;
  let last = 0;
  let visible = true;
  /** Without motion the loop only runs until everything has settled. */
  let restAt = 0;

  const frame = (ms: number) => {
    const elapsed = last ? Math.max((ms - last) / 1000, 0.001) : 1 / 60;
    last = ms;
    const dt = Math.min(elapsed, 1 / 8);
    now += dt * (now < END ? pace : 1);
    const t = reduced ? 0 : now; // idle motion stands still when reduced
    if (!reduced) adapt(elapsed);
    while (cues.length && now >= cues[0][0]) {
      const cue = cues.shift()![1];
      if (cue === "gold" && !reduced) {
        burstAt = now;
        jumpAt = now + 0.1;
        spinTarget += Math.PI * 2;
        units.forEach((u) => {
          if (u.spot) return;
          u.p.set(towerX(0), topOf(0) + podium.cards[0][1] * 0.9, 0.4);
          u.v.set((u.r[0] - 0.5) * 11, 3 + u.r[1] * 6.5, (u.r[2] - 0.35) * 6);
        });
      }
      onCue(cue);
    }
    if (!reduced) {
      eased.x = damp(eased.x, mouse.x, 4, dt);
      eased.y = damp(eased.y, mouse.y, 4, dt);
    }

    // The hall is dark until the lamps strike.
    const lamps = [0, 1, 2].map((i) => strike(now - LAMPS[i]));
    const day = smooth((now - 1.6) / 1.4);
    const gold = strike(now - GOLD);
    const power = (lamps[0] + lamps[1] + lamps[2]) / 3;
    key.intensity = 2.5 * clamp(power * 0.5 + day * 0.5);
    rimCyan.intensity = 2.2 * clamp(power);
    rimOrange.intensity = 3.4 * clamp(power);
    scene.environmentIntensity = 0.2 * clamp(0.15 + power * 0.4 + day * 0.45);
    beams.forEach(({ mesh, uniforms }, i) => {
      const tall = HALF_H - FLOOR + 0.6;
      const across = podium.apart * 1.25;
      mesh.position.set(towerX(i), FLOOR + tall / 2 + 0.4, -0.9);
      mesh.scale.set(across, tall, 1);
      lit[i] = damp(
        lit[i],
        (picked === i ? 1.6 : 0) + (open[i] ? 0.4 : 0),
        7,
        dt
      );
      const rest = i ? 0.3 : 0.3 + gold * 0.75;
      uniforms.power.value =
        lamps[i] * (1 - 0.62 * day) + rest * day + (picked === i ? 0.5 : 0);
      uniforms.time.value = t;
    });

    moveBlocks(t, dt);
    moveBit(t, dt);

    if (ribbon) {
      const u = ribbon.material.uniforms;
      if (!reduced) ribbon.userData.travel += dt * ribbon.userData.speed;
      u.offset.value = ribbon.userData.travel;
      u.time.value = t;
      u.from.value = 0;
      u.to.value = (reduced ? 1 : smooth((now - 2.2) / 2)) * 1.001;
    }
    backdrop.uniforms.horizon.value
      .set("#6a3a10")
      .lerp(color.set("#1b2f9e"), 0.45);
    backdrop.uniforms.core.value.set("#2b1a5a");
    backdrop.uniforms.center.value = podium.x;
    backdrop.uniforms.time.value = t;
    // Close on the towers at first, then back to where everything fits.
    const close = reduced ? 0 : 1 - smooth((now - 2.8) / 2.6);
    const down = wide ? -0.24 : -0.1;
    camera.position.set(
      eased.x * 0.35,
      down + 0.05 + eased.y * 0.16 - 0.3 * close,
      // A phone has no room at the sides to come closer.
      CAMERA_Z - (wide ? 1.6 : 0.4) * close
    );
    camera.lookAt(0, down - 0.3 * close, 0);
    camera.updateMatrixWorld();
    moveCards();
    grade.uniforms.time.value = t % 10;
    composer.render(dt);

    frameId = 0;
    if (visible && (!reduced || ms < restAt || now <= saidUntil))
      frameId = requestAnimationFrame(frame);
  };
  const wake = () => {
    restAt = performance.now() + 2500;
    if (frameId || !visible) return;
    last = 0;
    frameId = requestAnimationFrame(frame);
  };

  /* --------------------------------------------------------- lifecycle */
  place();
  const layout = new ResizeObserver(() => {
    if (hero.clientWidth === vw && hero.clientHeight === vh) return;
    place();
    wake();
  });
  layout.observe(hero);
  // Nothing to draw once the hero has scrolled away.
  const visibility = new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    cancelAnimationFrame(frameId);
    frameId = 0;
    if (visible) wake();
  });
  visibility.observe(hero);
  wake();

  return {
    pick(index) {
      picked = index;
      wake();
    },
    card(index, isOpen) {
      open[index] = isOpen;
      wake();
    },
    cheer,
    hurry() {
      pace = 3.4;
    },
    print(next) {
      if (next === text) return;
      text = next;
      const old = tapes;
      tapes = createTapeMaker(
        fontFamily || "monospace",
        renderer.capabilities.getMaxAnisotropy()
      );
      layTape();
      old.dispose();
      wake();
    },
    dispose() {
      abort.abort();
      cancelAnimationFrame(frameId);
      layout.disconnect();
      visibility.disconnect();
      tapes.dispose();
      environment.dispose();
      floor.mesh.dispose();
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        materials.forEach((m: THREE.Material) => m.dispose());
      });
      composer.passes.forEach((pass) => pass.dispose());
      composer.dispose();
      renderer.dispose();
    },
  };
}
