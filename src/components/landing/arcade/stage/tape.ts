import * as THREE from "three";

type Point = [x: number, y: number, z: number];

export interface TapeOptions {
  points: Point[];
  width: number;
  text: string;
  background: string;
  ink: string;
  /** World units per second; negative runs the other way. */
  speed?: number;
  /** How far the tape rolls around its own direction as it goes. */
  lean?: number;
  wave?: number;
  /** Lies on the floor instead of standing up. */
  flat?: boolean;
}

export type Tape = THREE.Mesh<
  THREE.BufferGeometry,
  THREE.ShaderMaterial & { uniforms: Record<string, THREE.IUniform> }
>;

const vertexShader = /* glsl */ `
  varying vec2 vUv; varying vec3 vN, vP;
  uniform float time, wave;
  void main() {
    vUv = uv;
    vec3 p = position;
    p.y += sin(uv.x * .55 - time * .9) * wave;
    p.z += cos(uv.x * .4 - time * .7) * wave * 1.4;
    vN = normalize(normal); vP = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  }`;

const fragmentShader = /* glsl */ `
  varying vec2 vUv; varying vec3 vN, vP;
  uniform sampler2D map; uniform vec3 bg, ink;
  uniform float offset, repeat, from, to, len, base;
  void main() {
    float k = vUv.x / len;
    if (k < from || k > to) discard;
    vec3 V = normalize(cameraPosition - vP);
    // Both faces read left to right, whichever way the tape is turned.
    float side = dot(vN, V) > 0. ? 1. : -1.;
    vec3 n = vN * side;
    float text = texture2D(map, vec2((vUv.x - offset) / repeat * side, vUv.y)).a;
    float e = min(vUv.y, 1. - vUv.y);
    float edge = smoothstep(.035, .045, e) * (1. - smoothstep(.06, .07, e));
    text = max(text * step(.07, e), edge);
    float lit = base + (1. - base) * smoothstep(0., .9, abs(dot(n, V)));
    lit *= mix(.5, 1., smoothstep(-5., 1.5, vP.z));
    float sheen = pow(clamp(dot(reflect(-normalize(vec3(-.4, .7, .6)), n), V), 0., 1.), 18.) * .35;
    gl_FragColor = vec4(mix(bg * lit + sheen, ink, text), 1.);
  }`;

const SEGMENTS = 420;

/** Makes text tapes: ribbons that follow a curve with looping lettering. */
export function createTapeMaker(fontFamily: string, anisotropy: number) {
  const textures = new Map<
    string,
    { texture: THREE.CanvasTexture; ratio: number }
  >();

  const lettering = (text: string) => {
    const cached = textures.get(text);
    if (cached) return cached;
    const height = 256;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    const font = `${Math.round(height * 0.98)}px ${fontFamily}`;
    ctx.font = font;
    const width = Math.min(8192, Math.ceil(ctx.measureText(text).width));
    canvas.width = width;
    canvas.height = height;
    ctx.font = font;
    ctx.fillStyle = "#fff";
    ctx.fillText(text, 0, height * 0.8, width);
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.anisotropy = anisotropy;
    const made = { texture, ratio: width / height };
    textures.set(text, made);
    return made;
  };

  const make = (options: TapeOptions): Tape => {
    const { width, lean = 0, wave = 0.1, flat = false } = options;
    const { texture, ratio } = lettering(options.text);
    const curve = new THREE.CatmullRomCurve3(
      options.points.map((p) => new THREE.Vector3(...p)),
      false,
      "centripetal"
    );
    const path = curve.getSpacedPoints(SEGMENTS);
    const length = curve.getLength();
    const position: number[] = [];
    const uv: number[] = [];
    const normal: number[] = [];
    const index: number[] = [];
    const up = new THREE.Vector3();
    const along = new THREE.Vector3();
    const face = new THREE.Vector3();
    path.forEach((p, i) => {
      along
        .copy(path[Math.min(SEGMENTS, i + 1)])
        .sub(path[Math.max(0, i - 1)])
        .normalize();
      if (flat) {
        up.set(0, 0, -1);
        face.set(0, 1, 0);
      } else {
        up.set(0, 1, 0).addScaledVector(along, -along.y).normalize();
        face.crossVectors(along, up).normalize();
        up.applyAxisAngle(along, lean * Math.sin((i / SEGMENTS) * Math.PI * 3));
      }
      for (const s of [-0.5, 0.5]) {
        position.push(
          p.x + up.x * s * width,
          p.y + up.y * s * width,
          p.z + up.z * s * width
        );
        normal.push(face.x, face.y, face.z);
        uv.push((i / SEGMENTS) * length, s + 0.5);
      }
      if (i < SEGMENTS) {
        const a = i * 2;
        index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(position, 3)
    );
    geometry.setAttribute(
      "normal",
      new THREE.Float32BufferAttribute(normal, 3)
    );
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        vertexShader,
        fragmentShader,
        uniforms: {
          map: { value: texture },
          bg: { value: new THREE.Color(options.background) },
          ink: { value: new THREE.Color(options.ink) },
          offset: { value: 0 },
          repeat: { value: ratio * width },
          from: { value: 0 },
          to: { value: 0 },
          len: { value: length },
          time: { value: 0 },
          wave: { value: wave },
          base: { value: flat ? 0.95 : 0.42 },
        },
      })
    );
    mesh.frustumCulled = false;
    mesh.userData = { speed: options.speed ?? 0, travel: 0 };
    return mesh;
  };

  const dispose = () => textures.forEach(({ texture }) => texture.dispose());
  return { make, dispose };
}
