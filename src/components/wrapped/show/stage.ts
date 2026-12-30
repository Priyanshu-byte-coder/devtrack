import * as THREE from "three";
import type { CreateProp } from "@/components/nd/stage/mountProp";
import { BIT_HEIGHT, createBit } from "@/components/landing/arcade/stage/bit";
import { FLOOR } from "@/components/landing/arcade/stage/world";
import {
  clamp01,
  createGlass,
  easeOut,
  hash,
  newBlock,
} from "@/components/nd/stage/glass";
import { DAYS, type Scene, type Shot, type Sign } from "./scenes";
import { getShow } from "./showState";

/** World units per block. */
const SCALE = 0.5;
/** Seconds a block takes to fly to its place in the next scene. */
const FLIGHT = 0.85;
const PIECES = 90;
const PARTY = [
  "#ffbe2e",
  "#22d8ff",
  "#2fdc6c",
  "#ff4f6d",
  "#b061ff",
  "#ffffff",
];

/** A wall of coloured light far behind everything. */
function createGlow() {
  const uniforms = {
    color: { value: new THREE.Color() },
    center: { value: 0.5 },
    time: { value: 0 },
  };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
      uniforms,
      // Fills the screen whatever the camera does.
      vertexShader: /* glsl */ `
        varying vec2 p;
        void main() { p = position.xy * .5 + .5; gl_Position = vec4(position.xy, 1., 1.); }`,
      fragmentShader: /* glsl */ `
        varying vec2 p; uniform vec3 color; uniform float center, time;
        void main() {
          vec2 d = (p - vec2(center, .66)) * vec2(1.25, 1.5);
          float light = exp(-dot(d, d) * 3.6) * (1. + .08 * sin(time * 1.3));
          gl_FragColor = vec4(color * light * .17, 1.);
        }`,
    })
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -9;
  return { mesh, uniforms };
}

/** Names pinned to the scene as real text, so they stay sharp. */
function createSigns(canvas: HTMLCanvasElement) {
  const layer = document.createElement("div");
  layer.className = "wr-signs";
  canvas.parentElement!.append(layer);
  const at = new THREE.Vector3();
  return {
    /** Signs left of `edge` (0 to 1) would sit on the copy: those hide. */
    show(
      signs: Sign[],
      edge: number,
      object: THREE.Object3D,
      camera: THREE.Camera
    ) {
      while (layer.childElementCount < signs.length)
        layer.append(document.createElement("span"));
      [...layer.children].forEach((child, i) => {
        const label = child as HTMLElement;
        const sign = signs[i];
        label.hidden = !sign;
        if (!sign) return;
        if (label.textContent !== sign.text) label.textContent = sign.text;
        label.toggleAttribute("data-strong", Boolean(sign.strong));
        object.localToWorld(at.set(...sign.at)).project(camera);
        const x = ((at.x + 1) / 2) * layer.clientWidth;
        const y = ((1 - at.y) / 2) * layer.clientHeight;
        label.style.visibility =
          x < layer.clientWidth * edge ? "hidden" : "visible";
        // The important one never leaves through the top.
        const top = sign.strong ? Math.max(y, 26) : y;
        label.style.transform = `translate(${x.toFixed(1)}px, ${top.toFixed(1)}px) translate(-50%, -50%)`;
      });
    },
    dispose: () => layer.remove(),
  };
}

/**
 * Year in Code's show: 365 blocks of glass, one for every day of the
 * player's year. Each story they fly apart and build something new.
 */
export const createShow: CreateProp = ({
  canvas,
  random,
  onClick,
  reduced,
}) => {
  const root = new THREE.Group();
  const object = new THREE.Group();
  object.scale.setScalar(SCALE);
  object.position.y = FLOOR;
  root.add(object);

  const glass = createGlass(DAYS);
  object.add(glass.mesh);
  const glow = createGlow();
  root.add(glow.mesh);
  const lamp = new THREE.PointLight("#ffffff", 0, 26, 1.1);
  lamp.position.set(2, 3.5, 6);
  root.add(lamp);

  const bit = createBit(random);
  object.add(bit.root);
  const signs = createSigns(canvas);

  const confetti = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.42, 0.42, 0.12),
    new THREE.MeshBasicMaterial(),
    PIECES
  );
  confetti.frustumCulled = false;
  const tint = new THREE.Color();
  for (let i = 0; i < PIECES; i++)
    confetti.setColorAt(i, tint.set(PARTY[i % PARTY.length]));
  object.add(confetti);

  const now = Array.from({ length: DAYS }, newBlock);
  const from = Array.from({ length: DAYS }, () => ({
    ...newBlock(),
    // The first scene is built from blocks that drop in.
    y: 40,
    size: 0,
  }));
  const order = Array.from({ length: DAYS }, () => random() * 0.45);
  const goal = newBlock();

  let scene: Scene | null = null;
  let since = 0;
  let clock = 0;
  let cheerAt = -9;
  let wide = true;
  let center = 0;
  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  let cut = true;
  let foot = 0;
  onClick(() => (cheerAt = clock));

  const mix = new THREE.Color();
  const point = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const size = new THREE.Vector3(1, 1, 1);

  return {
    object: root,
    haze: ["#060914", "#04050c"],
    layout(area) {
      wide = area.wide;
      center = wide ? 0.72 : 0.5;
      glow.uniforms.center.value = center;
      cut = true;
    },
    aim(camera, { pointer }) {
      if (!scene) return;
      const age = reduced ? 99 : clock - since;
      const shot: Shot = scene.shot(reduced ? 4 : age, wide);
      const ease = cut ? 1 : 1 - Math.exp(-3.4 * 0.016);
      const [x, y, z] = shot.from;
      eye.lerp(point.set(x, y, z), ease);
      look.lerp(point.set(...shot.to), ease);
      foot += ((wide ? 0 : getShow().foot) - foot) * ease;
      cut = false;
      camera.position
        .copy(eye)
        .multiplyScalar(SCALE)
        .add(point.set(pointer.x * 0.7, FLOOR + pointer.y * 0.4, 0));
      camera.lookAt(
        point.copy(look).multiplyScalar(SCALE).add(object.position)
      );
      // Slide the picture beside the copy without bending it.
      const { clientWidth: w, clientHeight: h } = canvas;
      // Buttons over the bottom: frame it for what's left above them.
      const above = Math.max(0.4, 1 - foot / h);
      const left = wide ? -w * 0.215 : (w * above - w) / 2;
      camera.setViewOffset(w * above, h * above, left, 0, w, h);
      camera.updateMatrixWorld();
      object.updateWorldMatrix(true, true);
      signs.show(
        age > 0.9 ? (scene.signs?.(age) ?? []) : [],
        wide ? 0.5 : 0,
        object,
        camera
      );
    },
    update({ t, dt }) {
      clock += dt;
      const show = getShow();
      const next = show.scenes?.[show.id];
      if (!next) return;
      if (next !== scene) {
        // A new year on the start screen, or a new story.
        from.forEach((block, i) => {
          if (!scene) return;
          const { color, ...rest } = now[i];
          Object.assign(block, rest);
          block.color.copy(color);
        });
        scene = next;
        since = clock;
      }
      const age = reduced ? 99 : clock - since;
      const ease = 1 - Math.exp(-5 * dt);
      mix.set(scene.color);
      glow.uniforms.color.value.lerp(mix, ease);
      glow.uniforms.time.value = t;
      lamp.color.lerp(mix, ease);
      lamp.intensity += ((scene.lamp ?? 26) - lamp.intensity) * ease;
      glass.fall.value += ((scene.fade ?? 1.1) - glass.fall.value) * ease;

      now.forEach((block, i) => {
        const p = clamp01((age - order[i]) / FLIGHT);
        goal.h = 1;
        goal.size = 1;
        goal.color.set(scene!.color);
        scene!.place(i, t, Math.max(0, age), goal);
        const start = from[i];
        const e = p * p * (3 - 2 * p);
        const hop = Math.sin(p * Math.PI);
        block.x = start.x + (goal.x - start.x) * e + hop * (hash(i) - 0.5) * 5;
        block.y =
          start.y + (goal.y - start.y) * e + hop * (3 + hash(i + 5) * 5);
        block.z =
          start.z + (goal.z - start.z) * e + hop * (hash(i + 9) - 0.5) * 5;
        block.h = start.h + (goal.h - start.h) * e;
        block.size = start.size + (goal.size - start.size) * e;
        block.glow = start.glow + (goal.glow - start.glow) * e + hop * 0.35;
        block.color.copy(start.color).lerp(goal.color, e);
        glass.set(i, block);
      });
      glass.commit();

      /* Bit */
      const spot = scene.bit?.(t, age);
      const landed = easeOut((age - 0.55) / 0.55);
      bit.root.visible = Boolean(spot) && landed > 0;
      if (spot) {
        const cheer = Math.sin(clamp01((clock - cheerAt) / 0.6) * Math.PI);
        const hop = spot.hop ?? 0;
        const up = Math.sin(hop * Math.PI);
        bit.root.position.set(
          spot.x,
          spot.y + (1 - landed) * 14 + up * 1.5 + cheer * 2,
          spot.z
        );
        bit.root.scale.setScalar(spot.tall / BIT_HEIGHT);
        bit.root.rotation.y +=
          (spot.turn - bit.root.rotation.y) * (1 - Math.exp(-9 * dt));
        const wag = Math.sin(t * 8) * 0.3;
        const arms = {
          stand: [0.1 + Math.sin(t * 1.6) * 0.05, 0.1],
          wave: [0.15, 2.5 + wag],
          cheer: [2.6 + wag * 0.6, 2.6 - wag * 0.6],
          hop: [0.3 + up * 1.4, 0.3 + up * 1.4],
          surf: [1.5 + wag * 0.4, 1.2 - wag * 0.4],
        }[spot.pose];
        bit.armL.rotation.z = -Math.max(arms[0], cheer * 2.6);
        bit.armR.rotation.z = Math.max(arms[1], cheer * 2.6);
        bit.legL.rotation.x = -up * 0.9;
        bit.legR.rotation.x = up * 0.6;
        bit.body.rotation.z =
          spot.pose === "surf" ? Math.sin(t * 1.9) * 0.12 : 0;
        bit.head.rotation.set(-0.08, Math.sin(t * 0.7) * 0.2, 0);
        const shut = t > 0 && t % 3.7 < 0.12;
        bit.eyes.forEach((lid) => (lid.scale.y = shut ? 0.1 : 1));
      }

      confetti.visible = Boolean(scene.confetti) && age > 1.1 && t > 0;
      if (confetti.visible) {
        for (let i = 0; i < PIECES; i++) {
          const fall = (t * (0.13 + hash(i) * 0.1) + hash(i * 5)) % 1;
          euler.set(t * (2 + hash(i) * 3), t * 2 + i, 0);
          matrix.compose(
            point.set(
              (hash(i * 7) - (wide ? 0.2 : 0.5)) * 36 +
                Math.sin(t * 1.5 + i) * 0.8,
              30 - fall * 32,
              (hash(i * 11) - 0.4) * 24
            ),
            turn.setFromEuler(euler),
            size
          );
          confetti.setMatrixAt(i, matrix);
        }
        confetti.instanceMatrix.needsUpdate = true;
      }
    },
    dispose: signs.dispose,
  };
};
