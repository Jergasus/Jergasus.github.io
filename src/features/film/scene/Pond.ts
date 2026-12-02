import { BufferAttribute, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, SRGBColorSpace, ShaderMaterial, SphereGeometry, Vector2, Vector3, type Texture } from 'three';

/*
 * The koi pond in real time, the cheap way, phone first (spec §8h; ported
 * from the prototype art/realtime/plaza/pond.js):
 * - the basin floor, its pebbles and its caustics are baked (pond.glb and its
 *   atlas, Plaza.ts), drawn with the environment;
 * - the water is one fan of triangles on the water line: a small Cycles cube
 *   map of the plaza (pondenv, six 90° faces in a 3 × 2 atlas) mixed in by
 *   Fresnel, four faint travelling ripple trains for the normal, a sun glint,
 *   and a depth tint from the rim (the shallow pebble shelf) to the middle;
 * - the koi are one fish mesh instanced 9 times in ONE draw call: each swims
 *   an elliptic loop in the deep middle, all in the vertex shader.
 * Display-referred like the rest of the plaza (no tone mapping).
 */

export interface PondMeta {
  centre: [number, number, number];
  ra: number;
  rb: number;
  surf: number;
  outline: [number, number, number][];
  harmonics: [number, number, number][];
}

export interface PondEnvMeta {
  faces: { dir: number[]; right: number[]; up: number[]; tile: number[] }[];
}

const srgb = (r: number, g: number, b: number) => new Color().setRGB(r, g, b, SRGBColorSpace);

/** GLSL that tells whether a world point is in the pond (the ground leaves it to the baked basin). */
export const pondGLSL = (p: PondMeta) => /* glsl */ `
  uniform vec3 uPondC; uniform vec3 uPondRight; uniform vec3 uPondFwd;
  float pondR(float th) {
    float cx = cos(th) / ${p.ra.toFixed(3)}, sy = sin(th) / ${p.rb.toFixed(3)};
    float e = 1.0 / sqrt(cx * cx + sy * sy);
    return e * (1.0 ${p.harmonics.map(([n, a, ph]) => `+ ${a.toFixed(3)} * sin(${n.toFixed(1)} * th + ${ph.toFixed(3)})`).join(' ')});
  }
  bool inPond(vec3 w, float margin) {
    vec2 d = vec2(dot(w - uPondC, uPondRight), dot(w - uPondC, uPondFwd));
    return length(d) < pondR(atan(d.y, d.x)) + margin;
  }`;

/** A seeded generator: the koi swim the same loops on every load (no Math.random). */
function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export interface Pond {
  group: Group;
  uTime: { value: number };
  /** The pond's uniforms for shaders that use pondGLSL. */
  uniforms: { uPondC: { value: Vector3 }; uPondRight: { value: Vector3 }; uPondFwd: { value: Vector3 } };
  dispose(): void;
}

export function createPond(p: PondMeta, env: PondEnvMeta, envTex: Texture, right: Vector3, fwd: Vector3, sun: Vector3): Pond {
  const C = new Vector3(...p.centre);
  const group = new Group();
  group.name = 'pond';
  const uTime = { value: 0 };

  /* ------------------------------------------------------------ water */
  const n = p.outline.length;
  const pos = new Float32Array((n + 1) * 3);
  const rim = new Float32Array(n + 1); // 0 on the water line .. 1 at the centre
  pos.set([C.x, C.y + p.surf, C.z], 0);
  rim[0] = 1;
  p.outline.forEach((q, i) => pos.set(q, (i + 1) * 3));
  const idx: number[] = [];
  for (let i = 0; i < n; i++) idx.push(0, 1 + ((i + 1) % n), 1 + i);
  const wg = new BufferGeometry();
  wg.setAttribute('position', new BufferAttribute(pos, 3));
  wg.setAttribute('rim', new BufferAttribute(rim, 1));
  wg.setIndex(idx);
  envTex.colorSpace = SRGBColorSpace;
  const faces = env.faces;
  const waterMat = new ShaderMaterial({
    uniforms: {
      uTime,
      uEnv: { value: envTex },
      uDir: { value: faces.map((f) => new Vector3(...f.dir)) },
      uRightF: { value: faces.map((f) => new Vector3(...f.right)) },
      uUpF: { value: faces.map((f) => new Vector3(...f.up)) },
      uTile: { value: faces.map((f) => new Vector2(f.tile[0], f.tile[1])) },
      uSun: { value: sun.clone().normalize() },
      uShallow: { value: srgb(0.15, 0.22, 0.2) },
      uDeep: { value: srgb(0.1, 0.14, 0.08) },
      uRight: { value: right },
      uFwd: { value: fwd },
    },
    vertexShader: /* glsl */ `
      attribute float rim; varying float vRim; varying vec3 vW;
      void main() { vRim = rim; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform sampler2D uEnv;
      uniform vec3 uDir[6]; uniform vec3 uRightF[6]; uniform vec3 uUpF[6]; uniform vec2 uTile[6];
      uniform vec3 uSun, uShallow, uDeep, uRight, uFwd;
      varying float vRim; varying vec3 vW;
      vec3 env(vec3 r) {
        int k = 0; float best = -2.0;
        for (int i = 0; i < 6; i++) { float d = dot(r, uDir[i]); if (d > best) { best = d; k = i; } }
        vec3 D = uDir[0], R = uRightF[0], U = uUpF[0]; vec2 T = uTile[0];
        for (int i = 0; i < 6; i++) if (i == k) { D = uDir[i]; R = uRightF[i]; U = uUpF[i]; T = uTile[i]; }
        vec2 uv = clamp(vec2(dot(r, R), dot(r, U)) / dot(r, D) * 0.5 + 0.5, 0.004, 0.996);
        return texture2D(uEnv, vec2((T.x + uv.x) / 3.0, (1.0 - T.y + uv.y) / 2.0)).rgb;
      }
      void main() {
        vec2 ab = vec2(dot(vW, uRight), dot(vW, uFwd));
        // a faint surface: four trains at unrelated angles and scales, small enough to never draw a lattice
        vec2 g = 0.0035 * cos(dot(ab, vec2(5.1, 3.3)) - uTime * 1.7) * normalize(vec2(5.1, 3.3))
               + 0.0030 * cos(dot(ab, vec2(-3.7, 6.2)) - uTime * 1.3) * normalize(vec2(-3.7, 6.2))
               + 0.0025 * cos(dot(ab, vec2(9.3, -7.1)) - uTime * 2.3) * normalize(vec2(9.3, -7.1))
               + 0.0060 * cos(dot(ab, vec2(1.3, -0.9)) - uTime * 0.4) * normalize(vec2(1.3, -0.9));
        vec3 nrm = normalize(vec3(0.0, 1.0, 0.0) - uRight * g.x - uFwd * g.y);
        vec3 V = normalize(cameraPosition - vW);
        vec3 R = reflect(-V, nrm);
        float F = 0.02 + 0.98 * pow(1.0 - max(dot(nrm, V), 0.0), 5.0);
        F = clamp(F * 1.3, 0.0, 0.5);
        float depth = smoothstep(0.02, 0.3, vRim);
        vec3 tint = mix(uShallow, uDeep, depth);
        float a = mix(0.6, 0.93, depth);
        vec3 refl = env(R) + vec3(1.0, 0.85, 0.6) * pow(max(dot(R, uSun), 0.0), 400.0) * 1.5;
        float A = clamp(a + F * (1.0 - a), 0.0, 1.0);
        vec3 col = (tint * a * (1.0 - F) + refl * F) / max(A, 1e-3);
        A = max(A, 0.6 * (1.0 - smoothstep(0.0, 0.035, vRim)));
        gl_FragColor = vec4(col, A);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const water = new Mesh(wg, waterMat);
  water.name = 'pond-water';
  water.renderOrder = 25;
  water.frustumCulled = false;

  /* ------------------------------------------------------------ koi */
  const body = new SphereGeometry(0.5, 14, 8);
  const bp = body.attributes.position;
  const bn = body.attributes.normal;
  const bodyPos: number[] = [];
  const bodyNrm: number[] = [];
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    const f = 0.32 + 0.68 * MathUtils.smoothstep(x + 0.5, 0, 0.55);
    bodyPos.push(x, bp.getY(i) * 0.18 * f, bp.getZ(i) * 0.22 * f);
    bodyNrm.push(bn.getX(i), bn.getY(i), bn.getZ(i));
  }
  const kIdx = Array.from(body.index!.array as ArrayLike<number>);
  body.dispose();
  const part: number[] = new Array(bp.count).fill(0);
  const addTri = (verts: number[][]) => {
    const base = bodyPos.length / 3;
    for (const v of verts) {
      bodyPos.push(v[0], v[1], v[2]);
      bodyNrm.push(0, 1, 0);
      part.push(1);
    }
    for (let i = 1; i < verts.length - 1; i++) kIdx.push(base, base + i, base + i + 1, base, base + i + 1, base + i);
  };
  addTri([[-0.49, 0, 0], [-0.82, 0.012, 0.22], [-0.68, 0, 0], [-0.82, -0.012, -0.22]]); // the forked tail
  for (const s of [-1, 1]) addTri([[0.16, -0.01, s * 0.06], [0.09, -0.03, s * 0.18], [0.04, -0.02, s * 0.09]]);
  const kg = new InstancedBufferGeometry();
  kg.setAttribute('position', new Float32BufferAttribute(bodyPos, 3));
  kg.setAttribute('normal', new Float32BufferAttribute(bodyNrm, 3));
  kg.setAttribute('part', new Float32BufferAttribute(part, 1));
  kg.setIndex(kIdx);
  const rnd = seeded(7);
  const KINDS = [0, 1, 2, 0, 1, 0, 2, 1, 0]; // kohaku, sanke, ogon
  const N = KINDS.length;
  const path = new Float32Array(N * 4);
  const swim = new Float32Array(N * 4);
  const kind = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const rx = p.ra * (0.18 + 0.2 * rnd());
    const ry = p.rb * (0.16 + 0.2 * rnd());
    const ca = (rnd() - 0.5) * (p.ra * 1.05 - 2 * rx);
    const cb = (rnd() - 0.5) * (p.rb * 1.0 - 2 * ry);
    path.set([ca, cb, rx, ry * (rnd() < 0.5 ? -1 : 1)], i * 4);
    const L = 0.75 + 0.25 * rnd();
    swim.set([(0.35 + 0.25 * rnd()) / Math.max(rx, ry), rnd() * 6.283, L, -0.2 - 0.06 * rnd()], i * 4);
    kind.set([KINDS[i], rnd() * 10], i * 2);
  }
  kg.setAttribute('iPath', new InstancedBufferAttribute(path, 4));
  kg.setAttribute('iSwim', new InstancedBufferAttribute(swim, 4));
  kg.setAttribute('iKind', new InstancedBufferAttribute(kind, 2));
  kg.instanceCount = N;
  const koiMat = new ShaderMaterial({
    uniforms: {
      uTime,
      uC: { value: C },
      uRight: { value: right },
      uFwd: { value: fwd },
      uSun: { value: sun.clone().normalize() },
      uWhite: { value: srgb(0.8, 0.8, 0.74) },
      uRed: { value: srgb(0.72, 0.26, 0.1) },
      uBlack: { value: srgb(0.05, 0.045, 0.04) },
      uGold: { value: srgb(0.82, 0.62, 0.26) },
      uUnder: { value: srgb(0.08, 0.12, 0.1) },
    },
    vertexShader: /* glsl */ `
      attribute float part; attribute vec4 iPath; attribute vec4 iSwim; attribute vec2 iKind;
      uniform float uTime; uniform vec3 uC, uRight, uFwd;
      varying vec3 vL; varying vec3 vN; varying float vPart; varying vec2 vKind;
      void main() {
        float L = iSwim.z;
        float t = uTime * iSwim.x + iSwim.y;
        vec2 pp = iPath.xy + vec2(iPath.z * cos(t), iPath.w * sin(t));
        vec2 tg = normalize(vec2(-iPath.z * sin(t), iPath.w * cos(t)));
        vec3 f = uRight * tg.x + uFwd * tg.y;
        vec3 s = normalize(cross(vec3(0.0, 1.0, 0.0), f));
        vec3 l = position;
        float tailw = clamp(0.5 - l.x, 0.0, 1.3);
        l.z += 0.07 * tailw * sin(l.x * 7.0 - uTime * 6.0 + iSwim.y);
        vec3 w = uC + uRight * pp.x + uFwd * pp.y + vec3(0.0, iSwim.w, 0.0) + (f * l.x + s * l.z + vec3(0.0, l.y, 0.0)) * L;
        vL = position; vN = f * normal.x + s * normal.z + vec3(0.0, normal.y, 0.0); vPart = part; vKind = iKind;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun, uWhite, uRed, uBlack, uGold, uUnder;
      varying vec3 vL; varying vec3 vN; varying float vPart; varying vec2 vKind;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec2 q = vec2(vL.x * 6.0, vL.z * 9.0) + vKind.y;
        vec3 col = uWhite;
        if (vKind.x < 2.5) {
          col = mix(uWhite, uRed, smoothstep(0.5, 0.56, vnoise(q)));
          if (vKind.x > 0.5) col = mix(col, uBlack, smoothstep(0.7, 0.74, vnoise(q * 2.3 + 5.0)));
        }
        if (vKind.x > 1.5) col = uGold * (0.85 + 0.3 * vnoise(q * 3.0));
        if (vPart > 0.5) col = mix(col, uWhite, 0.6);
        float lit = 0.62 + 0.5 * max(dot(normalize(vN), uSun), 0.0);
        gl_FragColor = vec4(mix(col * lit, uUnder, 0.4), 1.0);
        #include <colorspace_fragment>
      }`,
    side: DoubleSide,
    transparent: true, // sorted with the water (after it), still fully opaque
  });
  const koi = new Mesh(kg, koiMat);
  koi.name = 'koi';
  koi.frustumCulled = false;
  koi.renderOrder = 26;
  group.add(koi, water);
  return {
    group,
    uTime,
    uniforms: { uPondC: { value: C }, uPondRight: { value: right }, uPondFwd: { value: fwd } },
    dispose() {
      wg.dispose();
      waterMat.dispose();
      kg.dispose();
      koiMat.dispose();
    },
  };
}
