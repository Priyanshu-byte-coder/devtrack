import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { createBlockGeometry } from "./blockGeometry";

/** Height of the floor in world units; the camera looks straight ahead. */
export const FLOOR = -3.4;

/** Coloured fog that fills the space behind everything. */
export function createBackdrop() {
  const uniforms = {
    horizon: { value: new THREE.Color() },
    core: { value: new THREE.Color() },
    center: { value: 0 },
    time: { value: 0 },
  };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 130),
    new THREE.ShaderMaterial({
      depthWrite: false,
      uniforms,
      vertexShader: /* glsl */ `
        varying vec2 p;
        void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: /* glsl */ `
        varying vec2 p; uniform vec3 horizon, core; uniform float center, time;
        float h(vec2 q) { return fract(sin(dot(q, vec2(41.3, 289.1))) * 43758.5); }
        float n(vec2 q) {
          vec2 i = floor(q), f = fract(q); f = f * f * (3. - 2. * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          float y = p.y / 24., x = (p.x - center * 5.) / 40.;
          float fog = n(p * .07 + vec2(time * .05, 0.)) * .6 + n(p * .16 - vec2(time * .04, 0.)) * .4;
          vec3 c = vec3(.0006, .0007, .0018);
          c += horizon * exp(-abs(y) * 3.4) * (.35 + .65 * fog) * .15 * exp(-x * x * .6);
          c += core * exp(-(x * x * 1.4 + y * y * 1.7)) * (.35 + .65 * fog) * .13;
          gl_FragColor = vec4(c, 1.);
        }`,
    })
  );
  mesh.position.z = -70;
  // Opaque things are drawn first, so the fog's costly shader only runs where it
  // shows. Nothing opaque stands behind it, so the picture is the same.
  mesh.renderOrder = 10;
  return { mesh, uniforms };
}

/** Glossy grid floor: blurred reflections under neon lines. */
export function createFloor(resolution: number) {
  const mesh = new Reflector(new THREE.PlaneGeometry(160, 90), {
    textureWidth: resolution,
    textureHeight: resolution,
    clipBias: 0.002,
    multisample: 0,
    shader: {
      name: "LandingFloor",
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        shift: { value: 0 },
        line: { value: new THREE.Color("#2b6cff") },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 w;
        void main() {
          vUv = textureMatrix * vec4(position, 1.);
          w = (modelMatrix * vec4(position, 1.)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform vec3 line; uniform float shift;
        varying vec4 vUv; varying vec3 w;
        void main() {
          vec2 uv = vUv.xy / vUv.w; vec3 r = vec3(0.); float total = 0.;
          float spread = .0014 + .0011 * clamp(6. - w.z, 0., 12.);
          for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
            float k = exp(-float(i * i + j * j) * .35);
            r += texture2D(tDiffuse, uv + vec2(float(i) * .9, float(j) * 2.2) * spread).rgb * k;
            total += k;
          }
          r /= total;
          vec2 g = vec2(w.x + shift, w.z) / 1.7, fw = fwidth(g);
          vec2 d = abs(fract(g - .5) - .5) / max(fw * 1.15, vec2(1e-4));
          vec2 grid = (1. - min(d, 1.)) * clamp(1. - fw * 2.2, 0., 1.);
          float dist = length(vec2(w.x * .55, w.z - 7.));
          vec3 c = r * .42 * exp(-dist * .06) + line * max(grid.x, grid.y) * .2 * exp(-dist * .085);
          gl_FragColor = vec4(c, .97 * smoothstep(62., 6., dist));
        }`,
    },
  });
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, FLOOR, -30);
  const material = mesh.material as THREE.ShaderMaterial;
  material.transparent = true;
  return { mesh, uniforms: material.uniforms };
}

/** The blocks: instanced cubes with their own colour and glow. */
export function createBlocks(count: number) {
  const geometry = createBlockGeometry(1, 1, 1, 1, 0.08);
  const glow = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  glow.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("glow", glow);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.42 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float glow; varying float vGlow;"
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvGlow = glow;"
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vGlow;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow;"
      );
  };
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh, glow };
}

/** Last pass: a touch of lens split, vignette and grain. */
export const gradeShader = {
  name: "LandingGrade",
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    speed: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 u;
    void main() { u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: /* glsl */ `
    varying vec2 u; uniform sampler2D tDiffuse; uniform float time, speed;
    float h(vec2 p) { return fract(sin(dot(p, vec2(12.9, 78.2)) + time) * 43758.5); }
    void main() {
      vec2 d = u - .5; float k = dot(d, d) * (.0035 + speed * .02);
      vec3 c = vec3(texture2D(tDiffuse, u - d * k).r, texture2D(tDiffuse, u).g, texture2D(tDiffuse, u + d * k).b);
      c *= 1. - smoothstep(.25, .95, length(d * vec2(1.05, 1.15))) * .55;
      c += (h(gl_FragCoord.xy) - .5) * .022;
      gl_FragColor = vec4(c, 1.);
    }`,
};
