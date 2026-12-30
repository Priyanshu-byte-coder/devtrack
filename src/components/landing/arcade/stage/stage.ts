import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { TIERS, tierForScore } from "@/lib/gamification/scoring";
import { SCORE_EVENT } from "../types";
import { BIT_HEIGHT, createBit } from "./bit";
import {
  BLOCKS,
  RING,
  TIER_HEIGHTS,
  createFormations,
  type BlockTarget,
  type Formation,
  type FormationName,
} from "./formations";
import { createTapeMaker, type Tape, type TapeOptions } from "./tape";
import { createTokens } from "./tokens";
import { compileScene } from "@/components/nd/stage/compileScene";
import { createComposer } from "@/components/nd/stage/composer";
import { releaseRenderer } from "@/components/nd/stage/releaseRenderer";
import {
  FLOOR,
  createBackdrop,
  createBlocks,
  createFloor,
  gradeShader,
} from "./world";

const FOV = 32;
const CAMERA_Z = 14;
/** Half the visible height at z = 0, where the objects stand. */
const HALF_H = CAMERA_Z * Math.tan((FOV * Math.PI) / 360);

type SceneName =
  | "dust"
  | "graph"
  | "tiers"
  | "vs"
  | "trophy"
  | "icons"
  | "one"
  | "heart"
  | "question"
  | "orbit";

/** Fog colours per section: [horizon, core]. */
const HAZE: Record<SceneName, [string, string]> = {
  dust: ["#1b2f9e", "#3a1f86"],
  graph: ["#0a5a3c", "#0b2e5c"],
  tiers: ["#4a2a8a", "#1a2a7a"],
  vs: ["#5a1f7a", "#15204f"],
  trophy: ["#6a3a10", "#2b1a5a"],
  icons: ["#123a8f", "#0d1c55"],
  one: ["#3c1f9a", "#241060"],
  heart: ["#7a1a45", "#2a1250"],
  question: ["#0d4470", "#0c1c48"],
  orbit: ["#0b5a3a", "#3a1f86"],
};

const CLICK_LINES = [
  "Hey! Careful, I'm load-bearing.",
  "Wheee.",
  "That one doesn't count as a commit.",
  "Again? Go open a PR.",
];

export interface StageElements {
  /** The landing <main>, which holds the [data-scene] sections. */
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  bubble: HTMLElement;
  /** Transparent button kept over Bit, so he can be clicked and focused. */
  bitButton: HTMLButtonElement;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (t: number) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};
/** Frame-rate independent easing toward a target. */
const damp = (from: number, to: number, rate: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-rate * dt));

function seededRandom(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

interface Section {
  el: HTMLElement;
  name: SceneName;
  top: number;
  height: number;
  room: Room;
}

/** Free space above the copy on narrow screens, in world units. */
interface Room {
  y: number;
  height: number;
  bottom: number;
}

interface Block {
  index: number;
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  color: THREE.Color;
  size: number;
  glow: number;
  r: [number, number, number];
  stiffness: number;
  switched: boolean;
  current: Formation | null;
}

/**
 * The landing page's 3D stage: Bit, the text tapes and 365 blocks that
 * rebuild into each section's object as it scrolls past. The page itself is
 * plain server-rendered HTML; this only draws behind it. Returns a cleanup.
 */
export function mountStage({
  root,
  canvas,
  bubble,
  bitButton,
}: StageElements): () => void {
  const abort = new AbortController();
  const on = { signal: abort.signal, passive: true } as const;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const random = seededRandom(7);
  const $$ = <T extends HTMLElement>(selector: string) => [
    ...root.querySelectorAll<T>(selector),
  ];

  /* ---------------------------------------------------------- renderer */
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    // Software rendering would crawl: the page shows its flat version then.
    failIfMajorPerformanceCaveat: true,
    powerPreference: "high-performance",
  });
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  // Integrated and phone GPUs start on the light setting; the loop lowers
  // the resolution further on anything that still can't keep up.
  const light = /Intel|Iris|Mali|Adreno|PowerVR|Apple GPU|Vega|Basic/i.test(
    gpu
  );
  let ratio = Math.min(devicePixelRatio || 1, light ? 1 : 1.5);
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 160);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.2;

  const key = new THREE.DirectionalLight("#fff4e6", 2.5);
  key.position.set(-5, 8, 11);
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
  const tokens = createTokens();
  scene.add(
    key,
    rimCyan,
    rimOrange,
    backdrop.mesh,
    floor.mesh,
    bit.root,
    blocks.mesh,
    tokens.group
  );

  const composer = createComposer(renderer, light ? 2 : 4);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.7, 1);
  const setBloomSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => setBloomSize(w / 2, h / 2); // blur needs no detail
  const grade = new ShaderPass(gradeShader);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(grade);

  const formation = createFormations(random);
  const units: Block[] = Array.from({ length: BLOCKS }, (_, index) => ({
    index,
    p: new THREE.Vector3(
      (random() - 0.5) * 30,
      (random() - 0.2) * 12,
      -6 - random() * 14
    ),
    v: new THREE.Vector3(),
    q: new THREE.Quaternion(),
    color: new THREE.Color("#1b2540"),
    size: 0,
    glow: 0,
    r: [random(), random(), random()],
    stiffness: 26 + random() * 26,
    switched: true,
    current: null,
  }));

  const fontFamily = getComputedStyle(root)
    .getPropertyValue("--font-game")
    .trim();
  const tapeMaker = createTapeMaker(
    fontFamily || "monospace",
    renderer.capabilities.getMaxAnisotropy()
  );

  /* ------------------------------------------------------------ layout */
  let vw = 1;
  let vh = 1;
  let halfW = 6;
  let wide = true;
  let hero = { x: 0, y: 0, scale: 0.4, k: 1 };
  let dock = { x: 0, scale: 0.1 };
  let heroTapes: Tape[] = [];
  let track: Tape | null = null;
  let scrollRange = 1;

  const sections: Section[] = $$("[data-scene]").map((el) => ({
    el,
    name: el.dataset.scene as SceneName,
    top: 0,
    height: 0,
    room: { y: 0, height: 1, bottom: 0 },
  }));

  const measureRoom = (section: Section): Room => {
    const toWorld = (px: number) => HALF_H * (1 - (2 * px) / vh);
    const copy = section.el.querySelector<HTMLElement>("[data-copy]");
    const copyTop =
      section.name === "question" ? vh * 0.46 : (copy?.offsetTop ?? vh * 0.5);
    const top = toWorld(72);
    const bottom = toWorld(Math.max(130, copyTop - 16));
    return { y: (top + bottom) / 2, height: top - bottom, bottom };
  };

  const measure = () => {
    for (const s of sections) {
      const rect = s.el.getBoundingClientRect();
      s.top = rect.top + scrollY;
      s.height = rect.height;
      s.room = measureRoom(s);
    }
    const last = sections[sections.length - 1];
    scrollRange = Math.max(1, last.top + last.height - vh);
  };

  const addTape = (options: TapeOptions) => {
    const tape = tapeMaker.make(options);
    scene.add(tape);
    return tape;
  };
  const removeTape = (tape: Tape) => {
    scene.remove(tape);
    tape.geometry.dispose();
    tape.material.dispose();
  };

  const place = () => {
    vw = innerWidth;
    vh = innerHeight;
    const aspect = vw / vh;
    halfW = HALF_H * aspect;
    wide = aspect > 1.2;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    renderer.setSize(vw, vh, false);
    composer.setPixelRatio(ratio);
    composer.setSize(vw, vh);
    measure();

    const free = sections[0].room;
    const narrowHeight = Math.min(free.height * 0.92, halfW * 1.9);
    hero = wide
      ? { x: halfW * 0.5, y: 0.05, scale: 6.5 / BIT_HEIGHT, k: 1 }
      : {
          x: halfW * 0.3,
          y: free.y + free.height * 0.03,
          scale: narrowHeight / BIT_HEIGHT,
          k: narrowHeight / 6.5,
        };
    dock = wide
      ? { x: halfW - 1.05, scale: 1.55 / BIT_HEIGHT }
      : { x: halfW - 0.62, scale: 1 / BIT_HEIGHT };

    heroTapes.forEach(removeTape);
    if (track) removeTape(track);
    const { x, y, k } = hero;
    const left = -halfW - 3;
    const right = halfW + 3;
    // The tape stands on its edge, so half its width has to clear the floor.
    const low = Math.max(
      FLOOR + 0.95 * k,
      wide ? -9 : Math.max(y - 2.75 * k, free.bottom + 0.75 * k)
    );
    const high = wide ? 5.6 : y + 2.6 * k;
    heroTapes = [
      // In low, behind his legs, once around the waist, out behind his back.
      addTape({
        text: "+10 XP PER COMMIT   +40 XP PER PULL REQUEST   +15 XP PER REVIEW   ",
        background: "#ff6a10",
        ink: "#120500",
        width: 1.3 * k,
        speed: 0.95,
        lean: 0.12,
        wave: 0.07 * k,
        points: [
          [left, low + 0.25, 1],
          [x - 5.4 * k, low, 0.2],
          [x - 1.6 * k, low + 0.15 * k, -2.5 * k],
          [x + 2.5 * k, y - 2.35 * k, -1.8 * k],
          [x + 3.1 * k, y - 1.95 * k, k],
          [x + 0.6 * k, y - 1.6 * k, 2.9 * k],
          [x - 2.4 * k, y - 1.05 * k, 1.9 * k],
          [x - 2.9 * k, y - 0.3 * k, -0.9 * k],
          [x - 0.4 * k, y + 0.35 * k, -3 * k],
          [x + 3.2 * k, y + 1.2 * k, -2.4 * k],
          [right + 2, y + 2.6 * k, -0.5],
        ],
      }),
      // The other way: high on the left, behind his cap, down to the right.
      addTape({
        text: "git commit   git push   open a pull request   review   merge   repeat   ",
        background: "#eef3ff",
        ink: "#070b1c",
        width: 1.15 * k,
        speed: -0.75,
        lean: 0.16,
        wave: 0.1 * k,
        points: [
          [left - 3, high + 0.2, -5],
          [x - 6 * k, high - 0.15, -5],
          [x - 2.4 * k, high - 0.9 * k, -4.6],
          [x + 1.4 * k, y + 1.7 * k, -4.4 * k],
          [x + 4 * k, y - 0.1 * k, -2.6 * k],
          [right + 1, y - 2.5 * k, 0.6],
        ],
      }),
    ];
    // The same tape laid flat: the track Bit runs on.
    track = addTape({
      text: "KEEP SCROLLING   KEEP SCORING   DON'T BREAK THE STREAK   ",
      background: "#ff6a10",
      ink: "#120500",
      width: wide ? 1.5 : 1,
      wave: 0,
      flat: true,
      points: [
        [left - 2, FLOOR + 0.03, 0.6],
        [0, FLOOR + 0.03, 0.6],
        [right + 2, FLOOR + 0.03, 0.6],
      ],
    });
  };

  /* ------------------------------------------------------------- state */
  let active = 0;
  let form: FormationName = "dust";
  let formAt = -9;
  let feature = -1;
  let heldFeature = -1;
  let spinAt = 0;
  let tier = 0;
  const group = { x: 0, y: 0, z: 0, scale: 0.2, ry: 0, rx: 0 };

  const setForm = (name: FormationName, now: number) => {
    if (name === form) return;
    form = name;
    formAt = now;
    for (const u of units) u.switched = false;
  };

  /** Where the current object stands, how big, and how it's turned. */
  const groupTarget = (f: Formation): typeof group => {
    const { room: free, top } = sections[active];
    const h = wide ? 4.7 : free.height * 0.88;
    const y = wide ? 0.42 : free.y;
    const fit = (height: number, width: number) =>
      Math.min(height / f.height, width / f.width);
    if (form === "graph")
      return {
        x: wide ? 0.25 : 0,
        y: wide ? 1.35 : y,
        z: 0,
        scale: (halfW * (wide ? 1.78 : 1.8)) / (wide ? 53 : 27),
        ry: wide ? -0.2 : -0.12,
        rx: -0.22,
      };
    if (form === "tiers")
      return { x: 0, y: FLOOR, z: 0, scale: wide ? 0.268 : 0.17, ry: 0, rx: 0 };
    if (form === "vs")
      return {
        x: 0,
        y,
        z: 0,
        scale: (wide ? 4.3 : Math.min(h, halfW * 1.05)) / 14,
        ry: 0,
        rx: 0,
      };
    if (form === "orbit")
      return {
        x: wide ? halfW * 0.45 : 0,
        y: wide ? 0.05 : free.y,
        z: 0,
        scale: wide ? fit(4.2, halfW * 1.06) : fit(h * 0.8, halfW * 1.95),
        ry: 0,
        rx: 0,
      };
    // Over Bit's head, while he answers.
    if (form === "question" && wide)
      return {
        x: halfW - 2.3,
        y: 1.05,
        z: 0,
        scale: fit(3.7, halfW * 0.6),
        ry: -0.3,
        rx: 0.04,
      };
    // The FAQ is longer than a phone screen: its object scrolls away with it.
    const scrolled =
      form === "question" && !wide
        ? Math.max(0, (scroll - top) / vh) * HALF_H * 2
        : 0;
    return {
      x: wide ? halfW * 0.47 : 0,
      y: y + scrolled,
      z: 0,
      scale: fit(h, wide ? halfW * 0.78 : halfW * 1.4),
      ry: -0.42,
      rx: 0.04,
    };
  };

  const towerX = (i: number) => (i - 2.5) * halfW * (wide ? 0.3 : 0.315);

  /* ------------------------------------------------------------- input */
  const mouse = new THREE.Vector2();
  const eased = new THREE.Vector2();
  const cursor = new THREE.Vector2(99, 99); // in world units, at z = 0
  addEventListener(
    "pointermove",
    (e) => {
      mouse.set((e.clientX / vw) * 2 - 1, 1 - (e.clientY / vh) * 2);
      cursor.set(mouse.x * halfW, mouse.y * HALF_H);
    },
    on
  );
  document.addEventListener("pointerleave", () => cursor.set(99, 99), on);

  let jumpAt = -9;
  let spin = 0;
  let spinTarget = 0;
  let clicks = 0;
  let quipUntil = 0;
  const seconds = () => performance.now() / 1000;
  bitButton.addEventListener(
    "click",
    () => {
      jumpAt = seconds();
      spinTarget += Math.PI * 2;
      bubble.textContent = CLICK_LINES[clicks++ % CLICK_LINES.length];
      quipUntil = jumpAt + 2.6;
    },
    on
  );
  addEventListener(
    SCORE_EVENT,
    () => {
      jumpAt = seconds();
      spinTarget += Math.PI * 2;
    },
    on
  );

  // He hops as he answers a question. `toggle` doesn't bubble.
  root.addEventListener(
    "toggle",
    (e) => {
      if (e.target instanceof HTMLDetailsElement && e.target.open)
        jumpAt = seconds();
    },
    { ...on, capture: true }
  );

  const features = $$("[data-feature]");
  features.forEach((el, i) => {
    const hold = () => (heldFeature = i);
    el.addEventListener("pointerenter", hold, on);
    el.addEventListener("focusin", hold, on);
    el.addEventListener("click", hold, on);
  });
  const release = () => (heldFeature = -1);
  addEventListener("wheel", release, on);
  addEventListener("touchmove", release, on);

  const tierLabels = $$("[data-tier]");
  const hud = document.getElementById("nd-score");
  const hudParts = {
    value: hud?.querySelector<HTMLElement>("[data-value]"),
    tier: hud?.querySelector<HTMLElement>("[data-name]"),
    bar: hud?.querySelector<HTMLElement>("[data-bar]"),
  };
  let shownScore = -1;
  let shownTier = "";

  /** The page keeps score: scrolling to the end takes you to Legend. */
  const updateHud = () => {
    const score = Math.round(clamp(scroll / scrollRange, 0, 1) * 1000);
    if (!hud || score === shownScore) return;
    shownScore = score;
    hudParts.value!.textContent = String(score).padStart(4, "0");
    hudParts.bar!.style.transform = `scaleX(${score / 1000})`;
    const name = tierForScore(score);
    if (name === shownTier) return;
    shownTier = name;
    hudParts.tier!.textContent = name;
    hud.dataset.tier = name;
    if (!reduced)
      hudParts.tier!.animate(
        [
          { transform: "translateY(-6px)", color: "#ffffff" },
          { transform: "none" },
        ],
        { duration: 400, easing: "steps(5)" }
      );
  };

  /* -------------------------------------------------------------- loop */
  const v = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const groupQ = new THREE.Quaternion();
  const ringQ = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const matrix = new THREE.Matrix4();
  const size = new THREE.Vector3();
  /** Parsing a colour string takes a while, and there are 365 a frame. */
  const parsed = new Map<string, THREE.Color>();
  const colorOf = (hex: string) => {
    let known = parsed.get(hex);
    if (!known) parsed.set(hex, (known = new THREE.Color(hex)));
    return known;
  };
  const pose = { x: 0, y: 6, scale: 0.4, ry: 0, hopAt: -9, aloft: 0 };
  let started = 0;
  let last = 0;
  /** Read once a frame: after the page has been written to it costs a layout. */
  let scroll = scrollY;
  let lastScroll = scroll;
  let velocity = 0;
  let stride = 0;
  let shift = 0;
  let trackOn = 0;
  let sampleTime = 0;
  let sampleFrames = 0;

  const letterTurn = (side: number, t: number) =>
    side * -0.3 + Math.sin(t * 0.8) * 0.05 + eased.x * 0.12;

  /** Writes the block's world position into `v`. */
  const locate = (u: Block, e: BlockTarget, t: number) => {
    if (e.kind === "dust") {
      // Placed by where it shows on screen, so it never drifts behind the
      // copy: right of it, or in the free space above it on narrow screens.
      const free = sections[active].room;
      const span = wide ? 1.05 : 2;
      const x = halfW * ((wide ? 0.62 : 0) + (e.x / 2.5) * span * 1.05);
      const drift = (e.y + t * 0.008 * (0.4 + u.r[0])) % 1;
      const y = wide
        ? FLOOR + 0.3 + drift * 7.4
        : free.y + (drift - 0.5) * free.height;
      const away = (CAMERA_Z - e.z) / CAMERA_Z;
      v.set(x * away + Math.sin(t * 0.15 + u.r[0] * 20) * 0.4, y * away, e.z);
    } else if (e.kind === "tier") {
      v.set(
        towerX(e.group) + e.x * group.scale,
        FLOOR + (e.y + 0.5) * group.scale,
        e.z * group.scale
      );
    } else if (e.kind === "vs") {
      const a = letterTurn(e.group, t);
      v.set(
        e.group * halfW * (wide ? 0.68 : 0.42) +
          (e.x * Math.cos(a) + e.z * Math.sin(a)) * group.scale,
        group.y + e.y * group.scale,
        (e.z * Math.cos(a) - e.x * Math.sin(a)) * group.scale
      );
    } else if (e.kind === "orbit") {
      const angle = e.wave! + t * RING.speed;
      v.set(Math.cos(angle) * e.x, e.y, Math.sin(angle) * e.x)
        .multiplyScalar(group.scale)
        .applyQuaternion(ringQ);
      v.x += group.x;
      v.y += group.y;
    } else {
      const lift =
        e.wave === undefined
          ? 0
          : Math.max(0, Math.sin(t * 1.3 - e.wave * 0.16)) ** 6 * 1.6;
      v.set(e.x, e.y, e.z + lift);
      // Narrow screens stack the year's two halves, so its days stay big.
      if (e.wave !== undefined && !wide) {
        const second = e.x > 0;
        v.x += second ? -14 : 13;
        v.y += second ? -4.5 : 4.5;
      }
      v.multiplyScalar(group.scale).applyQuaternion(groupQ);
      v.x += group.x;
      v.y += group.y;
      v.z += group.z;
    }
  };

  const moveBlocks = (now: number, t: number, dt: number) => {
    const next = formation(form);
    const to = groupTarget(next);
    const fresh = now - formAt < 0.02;
    for (const k of ["x", "y", "z", "scale", "ry", "rx"] as const)
      group[k] = fresh && k === "scale" ? to[k] : damp(group[k], to[k], 7, dt);
    const flat = form === "graph";
    euler.set(
      group.rx - eased.y * 0.12,
      group.ry +
        eased.x * (flat ? 0.08 : 0.3) +
        Math.sin(t * 0.6) * (flat ? 0.03 : 0.16),
      0
    );
    groupQ.setFromEuler(euler);
    ringQ.setFromEuler(
      euler.set(
        RING.tilt[0] + Math.sin(t * 0.35) * 0.05 - eased.y * 0.15,
        0,
        RING.tilt[1] + Math.sin(t * 0.28) * 0.06 + eased.x * 0.1
      )
    );
    tokens.group.position.set(group.x, group.y, 0);
    tokens.group.scale.setScalar(group.scale);
    tokens.update(form === "orbit", now - formAt, t, dt);

    const since = now - formAt;
    const quick = form.startsWith("icon");
    // Long copy scrolls over the free space there.
    const calmDust = form === "question" ? (wide ? 0.45 : 0) : 1;
    const steps = Math.ceil(dt / 0.012);
    const h = dt / steps; // small fixed steps: same motion at any frame rate
    for (const u of units) {
      const [r0, r1, r2] = u.r;
      const delay =
        next.targets[u.index].order * (quick ? 0.16 : 0.55) + r1 * 0.12;
      if (since > delay && !u.switched) {
        u.switched = true;
        u.current = next;
        if (!reduced) {
          u.v.x += (r0 - 0.5) * 9;
          u.v.y += (r1 - 0.3) * 8;
          u.v.z += (r2 - 0.2) * 9;
        }
      }
      u.current ??= next;
      const e = u.current.targets[u.index];
      const isDust = e.kind === "dust";
      locate(u, e, t);
      const k = isDust ? 5 : u.stiffness * (quick ? 2.2 : 1.35);
      const drag = 2 * Math.sqrt(k) * (isDust || reduced ? 1 : 0.82);
      if (!isDust) {
        // Blocks shy away from the cursor.
        const dx = u.p.x - cursor.x;
        const dy = u.p.y - cursor.y;
        const near = 0.9 - (dx * dx + dy * dy);
        if (near > 0) {
          const push = near * 26 * Math.min(dt, 0.03);
          u.v.x += dx * push * 2;
          u.v.y += dy * push * 2;
          u.v.z += push * 5;
        }
      }
      for (let i = 0; i < steps; i++) {
        u.v.x += ((v.x - u.p.x) * k - u.v.x * drag) * h;
        u.v.y += ((v.y - u.p.y) * k - u.v.y * drag) * h;
        u.v.z += ((v.z - u.p.z) * k - u.v.z * drag) * h;
        u.p.addScaledVector(u.v, h);
      }

      const speed = Math.min(1, u.v.length() * 0.12);
      if (isDust)
        q.setFromEuler(euler.set(t * 0.3 * r0 + r1 * 9, t * 0.25 + r2 * 9, 0));
      else if (e.kind === "tier") q.identity();
      else if (e.kind === "vs")
        q.setFromEuler(euler.set(0, letterTurn(e.group, t), 0));
      else if (e.kind === "orbit")
        q.setFromEuler(euler.set(0, -e.wave! - t * RING.speed, 0)).premultiply(
          ringQ
        );
      else q.copy(groupQ);
      u.q.slerp(q, 1 - Math.exp(-(10 - speed * 7) * dt));
      if (speed > 0.3 && !isDust && !reduced)
        u.q.multiply(
          q.setFromEuler(
            euler.set(speed * dt * 5 * (r0 - 0.5), speed * dt * 6, 0)
          )
        );

      const boost = e.kind === "tier" && e.group === tier ? 0.5 : 0;
      u.size = damp(
        u.size,
        isDust ? e.size * calmDust : e.size * group.scale,
        8,
        dt
      );
      u.glow = damp(u.glow, e.glow + boost, 6, dt);
      u.color.lerp(colorOf(e.color), 1 - Math.exp(-7 * dt));
      blocks.mesh.setMatrixAt(
        u.index,
        matrix.compose(u.p, u.q, size.setScalar(u.size))
      );
      blocks.mesh.setColorAt(u.index, u.color);
      blocks.glow.setX(u.index, u.glow);
    }
    blocks.mesh.instanceMatrix.needsUpdate = true;
    if (blocks.mesh.instanceColor) blocks.mesh.instanceColor.needsUpdate = true;
    blocks.glow.needsUpdate = true;
  };

  /** Hero-sized at the top, then a small companion that runs the track. */
  const moveBit = (now: number, t: number, dt: number, age: number) => {
    const section = sections[active];
    const { name } = section;
    const away = smooth(scroll / (vh * 0.85));
    const intro = reduced
      ? 1
      : 1 - Math.pow(1 - clamp((age - 0.1) / 1.3, 0, 1), 4);
    // 1 while he hangs in the air: in the hero, and inside the rings.
    pose.aloft = damp(pose.aloft, name === "orbit" ? 1 : 0, 5, dt);
    const aloft = Math.max(1 - away, pose.aloft);
    if (name === "orbit" && !reduced && now > spinAt) {
      spinAt = now + 5;
      jumpAt = now;
      spinTarget += Math.PI * 2;
    }

    if (name === "tiers") {
      const progress = clamp(
        (scroll - section.top) / Math.max(1, section.height - vh),
        0,
        1
      );
      const i = clamp(Math.floor(progress * 6.2), 0, 5);
      if (i !== tier) {
        tier = i;
        pose.hopAt = now;
      }
      tierLabels.forEach((el, n) => {
        el.style.left = `${toX(towerX(n))}px`;
        el.classList.toggle("is-on", n === tier);
      });
    }

    if (away < 1) {
      const top =
        hero.y -
        (hero.scale * BIT_HEIGHT) / 2 +
        Math.sin(t * 1.1) * 0.09 +
        (1 - intro) * 7;
      pose.x = THREE.MathUtils.lerp(hero.x, dock.x, away);
      pose.y =
        THREE.MathUtils.lerp(top, FLOOR + 0.02, away) +
        Math.sin(away * Math.PI) * 0.9;
      pose.scale = hero.scale * Math.pow(dock.scale / hero.scale, away);
    } else {
      let x = dock.x;
      let y = FLOOR + 0.02;
      let scale = dock.scale;
      if (name === "tiers") {
        x = towerX(tier);
        y = FLOOR + TIER_HEIGHTS[tier] * (wide ? 0.268 : 0.17);
        scale = (wide ? 1.5 : 0.95) / BIT_HEIGHT;
      } else if (name === "orbit") {
        // Same voxel size as the blocks circling him.
        x = group.x;
        y = group.y - (group.scale * BIT_HEIGHT) / 2 + Math.sin(t * 1.1) * 0.08;
        scale = group.scale;
      } else if (name === "question") {
        // Next to his answer, or out of the way of the long copy.
        if (wide) {
          x = halfW - 1.3;
          scale = 2.2 / BIT_HEIGHT;
        } else y = FLOOR - 2.4;
      }
      pose.x = damp(pose.x, x, 7, dt);
      pose.y = damp(pose.y, y, 9, dt);
      pose.scale = damp(pose.scale, scale, 6, dt);
    }

    const arc = (at: number, length: number) =>
      Math.sin(clamp((now - at) / length, 0, 1) * Math.PI);
    const hop = arc(pose.hopAt, 0.5);
    const jump = arc(jumpAt, 0.7);
    bit.root.position.set(
      pose.x,
      pose.y + hop * 0.7 + jump * pose.scale * (aloft > 0.5 ? 2 : 6),
      name === "tiers" || name === "orbit" ? 0 : 0.6 * away
    );
    bit.root.scale.setScalar(pose.scale);
    bit.root.rotation.z = Math.sin(t * 0.7) * 0.05 * aloft;
    bit.root.rotation.x = aloft * (0.03 + Math.sin(t * 0.8) * 0.03);

    const run =
      away > 0.3 && name !== "tiers" && name !== "orbit" && !reduced
        ? clamp(Math.abs(velocity) * 2.2, 0, 1)
        : 0;
    if (run > 0.05) stride += dt * (9 + Math.abs(velocity) * 5);
    spin = damp(spin, spinTarget, 5, dt);
    const face =
      away < 1
        ? -0.42 + Math.sin(t * 0.55) * 0.42 + eased.x * 0.35
        : -0.45 + eased.x * 0.3;
    pose.ry = damp(
      pose.ry,
      run > 0.15 ? (velocity > 0 ? -1.05 : 1.05) : face,
      8,
      dt
    );
    const swing = Math.sin(stride) * run;
    const up = Math.max(jump, hop);
    const breathe = Math.sin(t * 1.6) * 0.04;
    bit.body.rotation.set(
      run * 0.16,
      pose.ry + (reduced ? 0 : spin) + (1 - intro) * 5,
      0
    );
    bit.body.position.y = 0.5 + Math.abs(Math.sin(stride)) * run * 0.7;
    bit.legL.rotation.x =
      swing * 1.05 + aloft * (0.22 + Math.sin(t * 1.3) * 0.16) - up * 0.4;
    bit.legR.rotation.x =
      -swing * 1.05 +
      aloft * (Math.sin(t * 1.3 + 1.4) * 0.16 - 0.12) +
      up * 0.5;
    bit.armL.rotation.x = -swing * 1.1;
    bit.armR.rotation.x = swing * 1.1 - aloft * 0.15;
    bit.armL.rotation.z = -(0.1 + breathe + aloft * 0.28 + up * 2.3);
    bit.armR.rotation.z =
      0.1 + breathe + up * 2.3 + aloft * (0.55 + Math.sin(t * 1.1) * 0.12);
    bit.head.rotation.set(
      -eased.y * 0.2 + Math.sin(t * 1.6) * 0.02,
      eased.x * 0.28,
      aloft * Math.sin(t * 0.9) * 0.05
    );
    const blink = t % 3.7;
    const shut = !reduced && (blink < 0.12 || (blink > 0.28 && blink < 0.38));
    bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    bit.mouth.scale.set(1 - up * 0.2, 1 + up * 2.2, 1);

    // Keep the click target on him and the speech bubble over his head.
    const px = vh / (HALF_H * 2);
    const w = 9 * pose.scale * px;
    const h = BIT_HEIGHT * pose.scale * px;
    bitButton.style.width = `${w}px`;
    bitButton.style.height = `${h}px`;
    bitButton.style.transform = `translate(${toX(pose.x) - w / 2}px, ${toY(pose.y) - h}px)`;
    if (now > quipUntil) {
      const line = section.el.dataset.line ?? "";
      if (bubble.textContent !== line) bubble.textContent = line;
    }
    const talking =
      (wide &&
        away > 0.98 &&
        run < 0.3 &&
        name !== "tiers" &&
        name !== "orbit" &&
        bubble.textContent !== "") ||
      now < quipUntil;
    bubble.classList.toggle("is-on", talking);
    const inset = Math.max(12, vw - toX(pose.x) - w * 0.75);
    bubble.style.transform = `translate(${-inset}px, calc(${toY(pose.y) - h - 14}px - 100%))`;
    return { away, name };
  };

  const toX = (x: number) => (x / halfW / 2 + 0.5) * vw;
  const toY = (y: number) => (0.5 - y / HALF_H / 2) * vh;

  const pickForm = (now: number) => {
    let index = 0;
    sections.forEach((s, i) => {
      if (scroll + vh * 0.55 >= s.top) index = i;
    });
    if (index !== active) {
      active = index;
      spinAt = now + 1.2;
    }
    const s = sections[active];
    if (s.name === "icons") {
      const progress = clamp(
        (scroll - s.top) / Math.max(1, s.height - vh),
        0,
        1
      );
      const i =
        heldFeature >= 0
          ? heldFeature
          : clamp(Math.floor(progress * 9), 0, features.length - 1);
      if (i !== feature) {
        feature = i;
        features.forEach((el, n) => el.classList.toggle("is-on", n === i));
        s.room = measureRoom(s); // the open description moves the copy
      }
      setForm(`icon${i}`, now);
    } else setForm(s.name, now);
  };

  /** Lowers the resolution when frames take too long. */
  const adapt = (frame: number, age: number) => {
    if (age < 2.5 || frame > 1) return;
    sampleFrames++;
    sampleTime += frame;
    if (sampleTime < 1) return;
    if (sampleTime / sampleFrames > 0.027 && ratio > 0.65) {
      ratio = Math.max(0.65, ratio * 0.82);
      renderer.setPixelRatio(ratio);
      renderer.setSize(vw, vh, false);
      composer.setPixelRatio(ratio);
    }
    sampleTime = sampleFrames = 0;
  };

  let frameId = 0;
  const frame = (ms: number) => {
    frameId = requestAnimationFrame(frame);
    const now = ms / 1000;
    scroll = scrollY;
    if (!started) {
      started = last = now;
      lastScroll = scroll;
    }
    const elapsed = Math.max(now - last, 0.001);
    const dt = Math.min(elapsed, 1 / 8);
    const age = now - started;
    const t = reduced ? 0 : now; // idle motion stands still when reduced
    last = now;
    adapt(elapsed, age);

    const scrolled = (scroll - lastScroll) / vh;
    lastScroll = scroll;
    velocity = damp(velocity, clamp(scrolled / elapsed, -4, 4), 9, dt);
    if (!reduced) {
      eased.x = damp(eased.x, mouse.x, 4, dt);
      eased.y = damp(eased.y, mouse.y, 4, dt);
    }

    pickForm(now);
    moveBlocks(now, t, dt);
    const { away, name } = moveBit(now, t, dt, age);

    // Hero tapes draw themselves in, then run off as you leave.
    const leave = smooth((scroll / vh - 0.04) / 0.72);
    heroTapes.forEach((tape, i) => {
      const u = tape.material.uniforms;
      const drawn = reduced ? 1 : smooth((age - 0.3 - i * 0.25) / 1.5);
      if (!reduced)
        tape.userData.travel +=
          dt * tape.userData.speed * (1 + Math.abs(velocity) * 3);
      u.offset.value = tape.userData.travel;
      u.time.value = t;
      u.from.value = i ? 1 - drawn : leave * 1.01;
      u.to.value = i ? 1.001 - leave * 1.01 : drawn * 1.001;
      tape.visible = leave < 0.999;
    });
    shift -= scrolled * 2.2;
    const offTrack =
      name === "tiers" || name === "orbit" || name === "question";
    trackOn = damp(trackOn, away > 0.6 && !offTrack ? 1 : 0, 5, dt);
    if (track) {
      track.material.uniforms.from.value = 1 - trackOn;
      track.material.uniforms.to.value = 1.01;
      track.material.uniforms.offset.value = -shift;
      track.visible = trackOn > 0.004;
    }
    updateHud();

    const fade = 1 - Math.exp(-2.4 * dt);
    backdrop.uniforms.horizon.value.lerp(colorOf(HAZE[name][0]), fade);
    backdrop.uniforms.core.value.lerp(colorOf(HAZE[name][1]), fade);
    backdrop.uniforms.time.value = t;
    const centred = !wide || ["vs", "graph", "tiers"].includes(name);
    backdrop.uniforms.center.value = damp(
      backdrop.uniforms.center.value,
      centred ? 0 : halfW * 0.5,
      2,
      dt
    );
    floor.uniforms.shift.value = shift % 1.7;
    camera.position.set(eased.x * 0.35, 0.05 + eased.y * 0.16, CAMERA_Z);
    camera.lookAt(0, 0, 0);
    grade.uniforms.time.value = t % 10;
    grade.uniforms.speed.value = Math.min(1, Math.abs(velocity) * 0.5);
    composer.render(dt);
  };

  /* --------------------------------------------------------- lifecycle */
  place();
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  addEventListener(
    "resize",
    () => {
      // A phone's address bar sliding away isn't worth rebuilding for.
      if (innerWidth === vw && Math.abs(innerHeight - vh) < 120) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(place, 80);
    },
    on
  );
  // On narrow screens Bit stands above the hero's copy, so when a score card
  // replaces it he has to be fitted again.
  const heroCopy = sections[0].el.querySelector<HTMLElement>("[data-copy]");
  let copyHeight = heroCopy?.offsetHeight ?? 0;
  const layout = new ResizeObserver(() => {
    const height = heroCopy?.offsetHeight ?? 0;
    if (!wide && Math.abs(height - copyHeight) > 24) place();
    else measure();
    copyHeight = height;
  });
  layout.observe(root);
  if (heroCopy) layout.observe(heroCopy);
  // Nothing to draw once the footer has replaced the page, or until the
  // graphics driver has built the shaders: drawing earlier freezes the page.
  let ready = false;
  let visible = false;
  let disposed = false;
  const run = () => {
    cancelAnimationFrame(frameId);
    if (!ready || !visible) return;
    last = performance.now() / 1000;
    frameId = requestAnimationFrame(frame);
  };
  void compileScene(renderer, composer, scene, camera).then(() => {
    if (disposed) return;
    ready = true;
    canvas.dataset.ready = "";
    run();
  });
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    run();
  });
  visibility.observe(root);

  return () => {
    disposed = true;
    abort.abort();
    clearTimeout(resizeTimer);
    cancelAnimationFrame(frameId);
    layout.disconnect();
    visibility.disconnect();
    tapeMaker.dispose();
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
    releaseRenderer(renderer);
  };
}
