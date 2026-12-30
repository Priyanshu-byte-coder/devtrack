import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  createBackdrop,
  createFloor,
  gradeShader,
} from "@/components/landing/arcade/stage/world";
import { compileScene } from "./compileScene";

const FOV = 32;
export const CAMERA_Z = 14;
/** Half the visible height, in world units, at z = 0. */
export const HALF_H = Math.tan((FOV * Math.PI) / 360) * CAMERA_Z;

/** Where the object may stand, in world units at z = 0. */
export interface PropArea {
  /** Centre. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** True when the copy is next to the object instead of under it. */
  wide: boolean;
  /** Half the visible width: anything past it is off screen. */
  halfW: number;
}

export interface PropFrame {
  /** Clock for idle motion. Stands still under reduced motion. */
  t: number;
  /** Seconds since the last frame, for easing. */
  dt: number;
  /** Seconds since the object first showed, for the entrance. */
  age: number;
  /** Pointer, -1 to 1 on both axes, eased. */
  pointer: { x: number; y: number };
  /** 0 with the hero fully in view, 1 once it has scrolled away. */
  scroll: number;
}

/** One page's 3D object. */
export interface Prop {
  /** Added to the scene. Geometries and materials in it are disposed for you. */
  object: THREE.Object3D;
  /** Fog colours behind it: along the horizon, and around the centre. */
  haze: [horizon: string, core: string];
  /** Fit the object into the area. Called once at first, then on resizes. */
  layout(area: PropArea): void;
  update(frame: PropFrame): void;
  /** Its own view. Without it the camera looks straight ahead at the centre. */
  aim?(camera: THREE.PerspectiveCamera, frame: PropFrame): void;
  /** Anything `object` doesn't hold, such as textures. */
  dispose?(): void;
}

export interface PropContext {
  /** Its parent (.nd-stage) can hold HTML labels that follow the object. */
  canvas: HTMLCanvasElement;
  /** Seeded, so every visit builds the same object. */
  random: () => number;
  reduced: boolean;
  /** Integrated and phone GPUs: use fewer blocks where that's possible. */
  light: boolean;
  /** Clicks and taps on the canvas; x and y as in PropFrame.pointer. */
  onClick(handler: (x: number, y: number) => void): void;
}

export type CreateProp<D = undefined> = (ctx: PropContext, data: D) => Prop;

function seededRandom(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/**
 * Draws one page's object with the landing's light, fog and mirror floor.
 * Throws without WebGL 2 (or with only software rendering). Returns a cleanup.
 */
export function mountProp<D>(
  canvas: HTMLCanvasElement,
  create: CreateProp<D>,
  data: D
): () => void {
  const box = canvas.parentElement!;
  const abort = new AbortController();
  const on = { signal: abort.signal, passive: true } as const;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    failIfMajorPerformanceCaveat: true,
    powerPreference: "high-performance",
  });
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  const light = /Intel|Iris|Mali|Adreno|PowerVR|Apple GPU|Vega|Basic/i.test(
    gpu
  );
  let ratio = Math.min(devicePixelRatio || 1, light ? 1 : 1.5);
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
  scene.add(key, rimCyan, rimOrange, backdrop.mesh, floor.mesh);

  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: light ? 2 : 4,
    })
  );
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.7, 1);
  const setBloomSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => setBloomSize(w / 2, h / 2); // blur needs no detail
  const grade = new ShaderPass(gradeShader);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(grade);

  const click: Array<(x: number, y: number) => void> = [];
  const prop = create(
    {
      canvas,
      random: seededRandom(7),
      reduced,
      light,
      onClick: (handler) => void click.push(handler),
    },
    data
  );
  scene.add(prop.object);
  backdrop.uniforms.horizon.value.set(prop.haze[0]);
  backdrop.uniforms.core.value.set(prop.haze[1]);

  /* ------------------------------------------------------------ layout */
  let width = 0;
  let height = 0;
  const resize = () => {
    composer.setPixelRatio(ratio);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
  };
  const place = () => {
    if (box.clientWidth === width && box.clientHeight === height) return;
    width = Math.max(1, box.clientWidth);
    height = Math.max(1, box.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    resize();
    const halfW = HALF_H * camera.aspect;
    // The same query as .nd-hero in new-design.css.
    const wide = matchMedia("(min-width: 900px)").matches;
    prop.layout({
      x: wide ? halfW * 0.48 : 0,
      y: 0.05,
      width: halfW * (wide ? 0.94 : 1.8),
      height: HALF_H * (wide ? 1.62 : 1.7),
      wide,
      halfW,
    });
    backdrop.uniforms.center.value = wide ? halfW * 0.5 : 0;
  };

  /* ------------------------------------------------------------- input */
  const toPointer = (e: PointerEvent | MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    return new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((e.clientY - rect.top) / rect.height) * 2
    );
  };
  const mouse = new THREE.Vector2();
  const eased = new THREE.Vector2();
  addEventListener(
    "pointermove",
    (e) => mouse.copy(toPointer(e)).clampScalar(-1, 1),
    on
  );
  canvas.addEventListener(
    "click",
    (e) => {
      const { x, y } = toPointer(e);
      click.forEach((handler) => handler(x, y));
    },
    on
  );

  /* -------------------------------------------------------------- loop */
  let frameId = 0;
  let last = 0;
  let age = 0;
  let sampleTime = 0;
  let sampleFrames = 0;
  const frame = (ms: number) => {
    frameId = requestAnimationFrame(frame);
    const now = ms / 1000;
    const elapsed = last ? Math.max(now - last, 0.001) : 0.016;
    last = now;
    const dt = Math.min(elapsed, 1 / 8);
    age += dt;

    // Lower the resolution when frames take too long.
    if (age > 2.5 && elapsed < 1) {
      sampleFrames++;
      sampleTime += elapsed;
      if (sampleTime > 1) {
        if (sampleTime / sampleFrames > 0.027 && ratio > 0.65) {
          ratio = Math.max(0.65, ratio * 0.82);
          resize();
        }
        sampleTime = sampleFrames = 0;
      }
    }

    if (!reduced) eased.lerp(mouse, 1 - Math.exp(-4 * dt));
    const t = reduced ? 0 : now;
    const rect = box.getBoundingClientRect();
    const state: PropFrame = {
      t,
      dt,
      age: reduced ? 99 : age,
      pointer: eased,
      scroll: THREE.MathUtils.clamp(-rect.top / rect.height, 0, 1),
    };
    prop.update(state);
    backdrop.uniforms.time.value = t;
    if (prop.aim) prop.aim(camera, state);
    else {
      camera.position.set(eased.x * 0.35, 0.05 + eased.y * 0.16, CAMERA_Z);
      camera.lookAt(0, 0, 0);
    }
    grade.uniforms.time.value = t % 10;
    composer.render(dt);
  };

  place();
  const sizes = new ResizeObserver(place);
  sizes.observe(box);
  // Off screen there's nothing to draw. The first frame waits until the
  // graphics driver has built the shaders: drawing earlier freezes the page.
  let ready = false;
  let visible = false;
  let disposed = false;
  const run = () => {
    cancelAnimationFrame(frameId);
    last = 0;
    if (ready && visible) frameId = requestAnimationFrame(frame);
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
  visibility.observe(canvas);

  return () => {
    disposed = true;
    abort.abort();
    cancelAnimationFrame(frameId);
    sizes.disconnect();
    visibility.disconnect();
    prop.dispose?.();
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
  };
}
