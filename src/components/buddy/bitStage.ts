import * as THREE from "three";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { releaseRenderer } from "@/components/nd/stage/releaseRenderer";
import { FLIGHT_MS } from "./flight";

export interface BuddyPose {
  mode: "idle" | "run" | "jump";
  facingLeft: boolean;
  talking: boolean;
  /** performance.now() at take-off, while he flies home and just after. */
  flownAt: number;
}

/** The canvas is square, this many times as tall as Bit, so he can flip. */
export const CANVAS_RATIO = 1.5;
/** How he's seen on a page: here, and out of his corner (top/stage/guide.ts). */
export const FOV = 24;
export const DISTANCE =
  (BIT_HEIGHT * CANVAS_RATIO) / 2 / Math.tan((FOV * Math.PI) / 360);
/** From a little above: so much of the distance is up, and so much is back. */
const [UP, BACK] = [0.22, 0.975];
export const PITCH = Math.atan2(UP, BACK);
/** Seconds he celebrates after landing. */
const LANDED = 0.9;

const clamp = THREE.MathUtils.clamp;

export interface BitStage {
  /** While he's away he keeps moving but isn't drawn: nobody would see it. */
  setAway(away: boolean): void;
  dispose(): void;
}

/** The light he's in on a page. */
export function lightBit(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.1;
  const key = new THREE.DirectionalLight("#fff4e6", 2.7);
  key.position.set(-6, 10, 14);
  const cyan = new THREE.DirectionalLight("#22d8ff", 2.4);
  cyan.position.set(-10, 3, -6);
  const orange = new THREE.DirectionalLight("#ff7a2b", 2.4);
  orange.position.set(10, 4, -6);
  scene.add(key, cyan, orange, new THREE.HemisphereLight("#c9d8ff", "#33245c"));
}

/**
 * Draws the corner Bit in 3D. `read` gives his pose every frame. Throws
 * without WebGL; `onLost` is called if the browser takes the context away.
 */
export function mountBit(
  canvas: HTMLCanvasElement,
  read: () => BuddyPose,
  onLost: () => void
): BitStage {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const create = (gpuOnly: boolean) =>
    new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: gpuOnly,
      failIfMajorPerformanceCaveat: gpuOnly,
    });
  // He is small enough for a CPU to draw when the browser won't use the GPU.
  // A failed request leaves the canvas without a context, so it can ask again.
  let software = false;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = create(true);
  } catch {
    renderer = create(false);
    software = true;
  }
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, software ? 1 : 2));
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 200);
  camera.position.set(0, DISTANCE * UP, DISTANCE * BACK);
  camera.lookAt(0, 0, 0);
  lightBit(renderer, scene);

  let seed = 11;
  const bit = createBit(
    () => (seed = (seed * 16807) % 2147483647) / 2147483647
  );
  // Turns around his middle.
  const pivot = new THREE.Group();
  bit.root.position.y = -BIT_HEIGHT / 2;
  pivot.add(bit.root);
  scene.add(pivot);

  const abort = new AbortController();
  const look = { x: 0, y: 0 };
  addEventListener(
    "pointermove",
    (event) => {
      const box = canvas.getBoundingClientRect();
      look.x = clamp((event.clientX - box.x - box.width / 2) / 500, -1, 1);
      look.y = clamp((event.clientY - box.y - box.height / 2) / 500, -1, 1);
    },
    { signal: abort.signal, passive: true }
  );
  canvas.addEventListener("webglcontextlost", onLost, { signal: abort.signal });

  let away = false;
  let drawn = false;
  const render = () => {
    renderer.render(scene, camera);
    drawn = true;
  };

  const draw = (t: number, dt: number) => {
    const { mode, facingLeft, talking, flownAt } = read();
    const ease = dt ? 1 - Math.exp(-12 * dt) : 1;
    const flown = flownAt ? (performance.now() - flownAt) / FLIGHT_MS : 9;
    const flying = flown < 1;
    const landed = ((flown - 1) * FLIGHT_MS) / 1000;
    const proud = !flying && landed < LANDED;
    const running = mode === "run" && !flying;
    const jumping = mode === "jump" && !flying;

    // Two somersaults on the way down.
    pivot.rotation.x = flying
      ? THREE.MathUtils.smootherstep(flown, 0.04, 0.94) * Math.PI * 4
      : 0;
    const squash = proud ? Math.exp(-landed * 7) * Math.cos(landed * 20) : 0;
    bit.root.scale.set(1 + squash * 0.16, 1 - squash * 0.24, 1 + squash * 0.16);

    // At home he's turned a little towards the page.
    const yaw = running ? (facingLeft ? -1.15 : 1.15) : flying ? -0.2 : -0.32;
    bit.root.rotation.y += (yaw - bit.root.rotation.y) * ease;
    const follow = running || flying ? 0 : 1;
    bit.head.rotation.y +=
      (look.x * 0.75 * follow - bit.head.rotation.y) * ease;
    bit.head.rotation.x += (look.y * 0.3 * follow - bit.head.rotation.x) * ease;

    // Every now and then he waves.
    const wave = !running && !jumping && t % 11 > 9.4;
    const swing = Math.sin(t * 17) * (running ? 1 : 0);
    const up = flying || proud || jumping;
    const breathe = Math.sin(t * 2.4);
    bit.body.position.y =
      0.5 + (running ? Math.abs(Math.sin(t * 17)) * 0.7 : breathe * 0.12);
    const raise = (side: number) =>
      up ? 2.5 : side > 0 && wave ? 2.5 + Math.sin(t * 13) * 0.4 : 0.09;
    bit.armL.rotation.z += (-raise(-1) - bit.armL.rotation.z) * ease;
    bit.armR.rotation.z += (raise(1) - bit.armR.rotation.z) * ease;
    bit.armL.rotation.x = swing * 0.9;
    bit.armR.rotation.x = -swing * 0.9;
    bit.legL.rotation.x = up && !proud ? -0.7 : -swing * 0.95;
    bit.legR.rotation.x = up && !proud ? 0.5 : swing * 0.95;
    bit.mouth.scale.y = talking
      ? 1.2 + Math.sin(t * 24) * 0.9
      : proud || flying
        ? 2
        : 1;
    const shut = t % 3.6 < 0.13 && t > 1;
    bit.eyes.forEach((eye) => (eye.scale.y = shut ? 0.1 : 1));
    // Once is needed even when he's away, so his shaders are ready to fly.
    if (!away || !drawn) render();
  };

  let frameId = 0;
  let last = 0;
  const loop = (ms: number) => {
    frameId = requestAnimationFrame(loop);
    const pose = read();
    const busy =
      pose.mode !== "idle" || performance.now() - pose.flownAt < 2500;
    // Standing around needs no more than 30 frames a second.
    if (!busy && ms - last < 30) return;
    draw(ms / 1000, Math.min((ms - last) / 1000, 0.1));
    last = ms;
  };
  // Without motion one picture is enough.
  if (reduced) draw(0, 0);
  else frameId = requestAnimationFrame(loop);

  const sizes = new ResizeObserver(() => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    if (reduced) draw(0, 0);
  });
  sizes.observe(canvas);

  return {
    setAway(value) {
      // Back in view: the picture has to be there before the next frame is.
      if (away && !value && drawn) render();
      away = value;
    },
    dispose() {
      abort.abort();
      cancelAnimationFrame(frameId);
      sizes.disconnect();
      scene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      });
      releaseRenderer(renderer);
    },
  };
}
