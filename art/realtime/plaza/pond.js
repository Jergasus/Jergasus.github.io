/*
 * The koi pond in real time, the cheap way (phone first):
 * - the basin floor, its pebbles and its caustics are baked (pond.glb + its atlas), drawn in the
 *   main pass like the props;
 * - the water is one fan of triangles on the water line: a small Cycles cube map of the plaza
 *   (pondenv, six 90-degree faces in a 3 x 2 atlas, each face's axes in camera.json) mixed in by
 *   Fresnel, two travelling ripple waves for the normal, a sun glint, and a depth tint from the
 *   rim (shallow pebble shelf) to the middle;
 * - the koi are one fish mesh instanced 9 times in ONE draw call: each swims an elliptic loop in
 *   the deep middle, entirely in the vertex shader (no per-frame CPU work), its body waving.
 * Everything is display-referred like the rest of the page (no tone mapping on these materials).
 */
import * as THREE from 'three';

const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

/** The pond's outline radius at angle th (the same formula as build_torii.pond_r). */
export function pondR(p, th) {
  let e = 1 / Math.sqrt((Math.cos(th) / p.ra) ** 2 + (Math.sin(th) / p.rb) ** 2);
  let w = 1;
  for (const [n, a, ph] of p.harmonics) w += a * Math.sin(n * th + ph);
  return e * w;
}

/** GLSL for the same test, for shaders that must leave the pond out (the ground). */
export const pondGLSL = (p) => /* glsl */ `
  uniform vec3 uPondC; uniform vec3 uPondRight; uniform vec3 uPondFwd;
  float pondR(float th) {
    // (not pow(x, 2.0): GLSL pow is undefined for a negative base, which left the pond unmasked)
    float cx = cos(th) / ${p.ra.toFixed(3)}, sy = sin(th) / ${p.rb.toFixed(3)};
    float e = 1.0 / sqrt(cx * cx + sy * sy);
    return e * (1.0 ${p.harmonics.map(([n, a, ph]) => `+ ${a.toFixed(3)} * sin(${n.toFixed(1)} * th + ${ph.toFixed(3)})`).join(' ')});
  }
  bool inPond(vec3 w, float margin) {
    vec2 d = vec2(dot(w - uPondC, uPondRight), dot(w - uPondC, uPondFwd));
    return length(d) < pondR(atan(d.y, d.x)) + margin;
  }`;

export function buildPond({ meta, right, fwd, envTex, sun }) {
  const p = meta.pond;
  const C = new THREE.Vector3(...p.centre);
  const up = new THREE.Vector3(0, 1, 0);
  const group = new THREE.Group();
  const uTime = { value: 0 };

  /* ------------------------------------------------------------ water */
  const n = p.outline.length;
  const pos = new Float32Array((n + 1) * 3);
  const rim = new Float32Array(n + 1); // 0 on the water line .. 1 at the centre
  const surf = new THREE.Vector3(C.x, C.y + p.surf, C.z);
  pos.set([surf.x, surf.y, surf.z], 0);
  rim[0] = 1;
  p.outline.forEach((q, i) => pos.set(q, (i + 1) * 3));
  const idx = [];
  for (let i = 0; i < n; i++) idx.push(0, 1 + ((i + 1) % n), 1 + i);
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  wg.setAttribute('rim', new THREE.BufferAttribute(rim, 1));
  wg.setIndex(idx);
  const faces = meta.pondenv.faces;
  envTex.colorSpace = THREE.SRGBColorSpace;
  const water = new THREE.Mesh(
    wg,
    new THREE.ShaderMaterial({
      uniforms: {
        uTime,
        uEnv: { value: envTex },
        uDir: { value: faces.map((f) => new THREE.Vector3(...f.dir)) },
        uRightF: { value: faces.map((f) => new THREE.Vector3(...f.right)) },
        uUpF: { value: faces.map((f) => new THREE.Vector3(...f.up)) },
        uTile: { value: faces.map((f) => new THREE.Vector2(...f.tile)) },
        uSun: { value: sun.clone().normalize() },
        uShallow: { value: srgb(0.15, 0.22, 0.2) },  // teal-green, as the Cycles pond (sampled: 35 40 31 deep)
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
          vec3 D, R, U; vec2 T;
          for (int i = 0; i < 6; i++) if (i == k) { D = uDir[i]; R = uRightF[i]; U = uUpF[i]; T = uTile[i]; }
          vec2 uv = clamp(vec2(dot(r, R), dot(r, U)) / dot(r, D) * 0.5 + 0.5, 0.004, 0.996);
          return texture2D(uEnv, vec2((T.x + uv.x) / 3.0, (1.0 - T.y + uv.y) / 2.0)).rgb;
        }
        void main() {
          vec2 ab = vec2(dot(vW, uRight), dot(vW, uFwd));
          // two travelling ripple trains and a slow swell: the slope of the surface
          // four wave trains at unrelated angles and scales: no lattice, just a breathing surface
          // a faint surface: four trains at unrelated angles, small enough to never draw a lattice
          vec2 g = 0.0035 * cos(dot(ab, vec2(5.1, 3.3)) - uTime * 1.7) * normalize(vec2(5.1, 3.3))
                 + 0.0030 * cos(dot(ab, vec2(-3.7, 6.2)) - uTime * 1.3) * normalize(vec2(-3.7, 6.2))
                 + 0.0025 * cos(dot(ab, vec2(9.3, -7.1)) - uTime * 2.3) * normalize(vec2(9.3, -7.1))
                 + 0.0060 * cos(dot(ab, vec2(1.3, -0.9)) - uTime * 0.4) * normalize(vec2(1.3, -0.9));
          vec3 nrm = normalize(vec3(0.0, 1.0, 0.0) - uRight * g.x - uFwd * g.y);
          vec3 V = normalize(cameraPosition - vW);
          vec3 R = reflect(-V, nrm);
          float F = 0.02 + 0.98 * pow(1.0 - max(dot(nrm, V), 0.0), 5.0);
          F = clamp(F * 1.3, 0.0, 0.5);                             // the Cycles pond reflects softly at this angle
          float depth = smoothstep(0.02, 0.3, vRim);               // the shallow shelf, then the deep middle
          vec3 tint = mix(uShallow, uDeep, depth);
          float a = mix(0.6, 0.93, depth);                          // deep water hides the floor, as in Cycles
          vec3 refl = env(R) + vec3(1.0, 0.85, 0.6) * pow(max(dot(R, uSun), 0.0), 400.0) * 1.5;
          float A = clamp(a + F * (1.0 - a), 0.0, 1.0);
          vec3 col = (tint * a * (1.0 - F) + refl * F) / max(A, 1e-3);
          // the water line: a thin darker band where it meets the stones
          A = max(A, 0.6 * (1.0 - smoothstep(0.0, 0.035, vRim)));
          gl_FragColor = vec4(col, A);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide, // the fan's winding faces down in the plaza's Y-up frame
    }),
  );
  water.renderOrder = 5;
  water.frustumCulled = false;

  /* ------------------------------------------------------------ koi */
  const body = new THREE.SphereGeometry(0.5, 14, 8);
  const bp = body.attributes.position;
  const bodyPos = [];
  const bodyNrm = [];
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    const t = x + 0.5;
    const f = 0.32 + 0.68 * THREE.MathUtils.smoothstep(t, 0, 0.55);
    bodyPos.push(x, bp.getY(i) * 0.18 * f, bp.getZ(i) * 0.22 * f); // half-height 0.09 L, half-width 0.11 L (build_torii.koi)
    bodyNrm.push(body.attributes.normal.getX(i), body.attributes.normal.getY(i), body.attributes.normal.getZ(i));
  }
  const kIdx = [...body.index.array];
  const part = new Array(bp.count).fill(0);
  const addTri = (verts) => {
    const base = bodyPos.length / 3;
    verts.forEach((v) => {
      bodyPos.push(...v);
      bodyNrm.push(0, 1, 0);
      part.push(1);
    });
    for (let i = 1; i < verts.length - 1; i++) kIdx.push(base, base + i, base + i + 1, base, base + i + 1, base + i);
  };
  addTri([[-0.49, 0, 0], [-0.82, 0.012, 0.22], [-0.68, 0, 0], [-0.82, -0.012, -0.22]]); // the forked tail
  for (const s of [-1, 1]) addTri([[0.16, -0.01, s * 0.06], [0.09, -0.03, s * 0.18], [0.04, -0.02, s * 0.09]]);
  const kg = new THREE.InstancedBufferGeometry();
  kg.setAttribute('position', new THREE.Float32BufferAttribute(bodyPos, 3));
  kg.setAttribute('normal', new THREE.Float32BufferAttribute(bodyNrm, 3));
  kg.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  kg.setIndex(kIdx);
  // loops in the deep middle, seeded (the same every load)
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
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
  kg.setAttribute('iPath', new THREE.InstancedBufferAttribute(path, 4));
  kg.setAttribute('iSwim', new THREE.InstancedBufferAttribute(swim, 4));
  kg.setAttribute('iKind', new THREE.InstancedBufferAttribute(kind, 2));
  kg.instanceCount = N;
  const koi = new THREE.Mesh(
    kg,
    new THREE.ShaderMaterial({
      uniforms: {
        uTime, uC: { value: C }, uRight: { value: right }, uFwd: { value: fwd }, uSun: { value: sun.clone().normalize() },
        uWhite: { value: srgb(0.8, 0.8, 0.74) }, uRed: { value: srgb(0.72, 0.26, 0.1) },
        uBlack: { value: srgb(0.05, 0.045, 0.04) }, uGold: { value: srgb(0.82, 0.62, 0.26) },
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
          float tailw = clamp(0.5 - l.x, 0.0, 1.3);                 // the tail swings most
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
            col = mix(uWhite, uRed, smoothstep(0.5, 0.56, vnoise(q)));                       // kohaku patches
            if (vKind.x > 0.5) col = mix(col, uBlack, smoothstep(0.7, 0.74, vnoise(q * 2.3 + 5.0)));  // sanke spots
          }
          if (vKind.x > 1.5) col = uGold * (0.85 + 0.3 * vnoise(q * 3.0));                     // ogon
          if (vPart > 0.5) col = mix(col, uWhite, 0.6);                                        // pale fins
          float lit = 0.62 + 0.5 * max(dot(normalize(vN), uSun), 0.0);
          // drawn after the water (which cannot know they are there): the 8-14 cm of water above them
          gl_FragColor = vec4(mix(col * lit, uUnder, 0.4), 1.0);
          #include <colorspace_fragment>
        }`,
      side: THREE.DoubleSide,
      transparent: true, // sorted with the water (after it), still fully opaque
    }),
  );
  koi.frustumCulled = false;
  koi.renderOrder = 6;
  group.add(koi, water);
  return { group, uTime, uniforms: { uPondC: { value: C }, uPondRight: { value: right }, uPondFwd: { value: fwd } } };
}
