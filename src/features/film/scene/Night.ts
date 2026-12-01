import {
  AdditiveBlending,
  Color,
  DataTexture,
  Group,
  LinearFilter,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  ShaderMaterial,
  Vector3,
  type Material,
  type PerspectiveCamera,
} from 'three';
import { DRESSINGS } from '@/content/dressings';
import type { Locale } from '@/i18n/routing';
import { LENS_GLSL, bakedMaterial, blueprintLens, cursorLight, type BakedMaterial } from '@/features/stage/scene/bakedMaterial';
import { additive } from '@/features/stage/scene/glowMaterial';
import type { ShopKit } from '@/features/stage/scene/kit';
import { HALO_PLANE, LIT_CORE, SIGN_GLOW, signArt } from '@/features/stage/scene/signArt';
import { LENS, lensGoal, lensRadius, stepLens, trailStrength, type LensGoal, type LensInput } from '../lens';
import { ignite } from '../loader';
import type { FilmState } from '../state';
import { FACADE_Z, WINDOW, type FilmFrame } from '../timeline';
import { COLORSPACE, WARM_LINEAR, own, type Owned } from './common';

/*
 * Beat 1, night (spec §6): the neutral shop closed for the night, its window
 * lit, floating in the dark, with its sign readable in the visitor's language.
 * A warm light follows the finger or the cursor and is drawn to the window as
 * the camera dives (from the spike's world.ts). The glass itself reflects a
 * band that sweeps across as you approach, and turns into rippling light as
 * the camera touches it.
 *
 * Spec §8e: the shop lights up like a neon striking as the wireframe loader
 * hands over (loader.ts `ignite`, on its own clock), and a blueprint lens
 * around the cursor or the finger shows the chalk-blue plan under the night:
 * on the shop (bakedMaterial.ts), and on the ground and the dark behind it
 * (two additive planes that draw only inside the lens). Its strength is
 * `frame.lens` (a function of p); where it is and its finger trail are
 * ambient (lens.ts).
 */

const NIGHT_AMBIENT = new Color(0.016, 0.022, 0.05);
const ROOM_ON = new Color(1.25, 1.04, 0.82);
const WARM = new Color('#ffb877');
/** The lens's size at rest, as a share of its size under a pointer. */
const LENS_REST = 0.62;
/** How lit the night sign is: its letters read, softly (spec §8 "the sign in the night beat"). */
const SIGN_LEVEL = 0.62;

const glassMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: { uGlow: { value: 0 }, uSheen: { value: -1 }, uTime: { value: 0 }, uAspect: { value: 5 / 3 }, uWarm: { value: WARM_LINEAR.clone() } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uGlow; uniform float uSheen; uniform float uTime; uniform float uAspect; uniform vec3 uWarm;
      varying vec2 vUv;
      void main(){
        vec2 c = (vUv - 0.5) * vec2(uAspect, 1.0);
        float r = length(c);
        vec3 col = vec3(0.07, 0.05, 0.035);
        float a = 0.18;
        // a reflection band sweeping across the pane as you approach
        float s = vUv.x * 0.72 + vUv.y * 0.42;
        float band = exp(-pow((s - uSheen) * 6.0, 2.0)) * 0.7 + exp(-pow((s - uSheen + 0.2) * 18.0, 2.0)) * 0.5;
        col += vec3(1.0, 0.93, 0.84) * band * 0.45;
        a = max(a, band * 0.4);
        // the pane turns into warm light, rippling like a membrane, as the camera touches it
        float ripple = 0.5 + 0.5 * sin(r * 46.0 - uTime * 5.0 - uGlow * 26.0);
        ripple *= exp(-r * 1.8) * uGlow;
        col = mix(col, uWarm * (0.7 + 0.28 * ripple), uGlow);
        a = mix(a, 1.0, smoothstep(0.0, 0.85, uGlow));
        gl_FragColor = vec4(col, a);
        ${COLORSPACE}
      }`,
  });

/** Additive glow around a rectangle (bloom-like halo, no post pass). */
const haloMaterial = (half: [number, number]) =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: { uHalf: { value: half }, uStrength: { value: 0.3 }, uColor: { value: WARM.clone() } },
    vertexShader: /* glsl */ `
      varying vec2 vPos;
      void main(){ vPos = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec2 uHalf; uniform float uStrength; uniform vec3 uColor;
      varying vec2 vPos;
      void main(){
        vec2 q = abs(vPos) - uHalf;
        float d = length(max(q, 0.0));
        float inside = step(max(q.x, q.y), 0.0);
        float g = exp(-d * 2.2) * 0.8 + exp(-d * 0.7) * 0.25;
        g *= mix(1.0, 0.12, inside) * (1.0 - smoothstep(0.9, 1.95, d));
        gl_FragColor = vec4(uColor * g * uStrength, 1.0);
        ${COLORSPACE}
      }`,
  });

/** Radial additive pool (the window's light on the pavement). */
const poolMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: { uStrength: { value: 0.35 }, uColor: { value: WARM.clone() } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uStrength; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        vec2 c = (vUv - vec2(0.5, 1.0)) * vec2(1.0, 1.6);
        float g = pow(max(1.0 - length(c), 0.0), 2.2);
        gl_FragColor = vec4(uColor * g * uStrength, 1.0);
        ${COLORSPACE}
      }`,
  });

/** The ground and the dark behind the shop: invisible, except inside the lens, where the plan's grid shows. */
const lensBackdropMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uLensPoint: blueprintLens.point,
      uLensRadius: blueprintLens.radius,
      uLensOn: blueprintLens.on,
      uTrailHead: blueprintLens.trailHead,
      uTrailTail: blueprintLens.trailTail,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld; varying vec3 vNormal;
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${LENS_GLSL}
      varying vec3 vWorld; varying vec3 vNormal;
      void main(){
        float lens = lensMask();
        float ring = lensRing();
        if (lens <= 0.0 && ring <= 0.001) discard;
        float fog = exp(-pow(distance(vWorld, cameraPosition) * 0.045, 1.6));
        vec3 col = (LENS_PAPER * 3.0 + LENS_CHALK * blueprintGrid(vWorld, vNormal) * 0.5) * lens * fog + LENS_CHALK * ring * 0.3;
        gl_FragColor = vec4(col, 1.0);
        ${COLORSPACE}
      }`,
  });

/** The awning's 11 stripes, as a 1-px-high strip (SHOP_CONTRACT: stripe i is floor(u × 11)). */
function stripes(a: string, b: string): DataTexture {
  const N = 11;
  const PX = 8;
  const data = new Uint8Array(N * PX * 4);
  const ca = new Color(a);
  const cb = new Color(b);
  const rgb = { r: 0, g: 0, b: 0 };
  for (let i = 0; i < N * PX; i++) {
    (Math.floor(i / PX) % 2 === 0 ? ca : cb).getRGB(rgb, SRGBColorSpace);
    data.set([rgb.r * 255, rgb.g * 255, rgb.b * 255, 255].map(Math.round), i * 4);
  }
  const t = new DataTexture(data, N * PX, 1, RGBAFormat);
  t.colorSpace = SRGBColorSpace;
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** The drawn view: CSS px and the device pixel ratio (the lens is drawn in buffer pixels). */
export interface NightView {
  width: number;
  height: number;
  dpr: number;
}

/**
 * Throwaway copies of the night's materials, for compiling its programs
 * while the shop still downloads (FilmScene's Prewarm): the same shaders and
 * the same parameters (a light map on channel 1, a map, vertex colours with
 * alpha, the additive sign), so the real materials reuse those programs. The
 * caller keeps them alive until the real ones exist, then disposes them.
 */
export function nightPrograms(): { material: Material; colors: boolean }[] {
  const pixel = () => {
    const t = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
    t.colorSpace = SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const lightMap = pixel();
  lightMap.channel = 1;
  lightMap.flipY = false;
  const plain = bakedMaterial('#ffffff', lightMap, 1);
  const mapped = bakedMaterial('#ffffff', lightMap, 1);
  mapped.map = pixel();
  const painted = bakedMaterial('#ffffff', lightMap, 1);
  painted.map = mapped.map;
  painted.transparent = true;
  const room = bakedMaterial('#ffffff', lightMap, 1);
  room.vertexColors = true;
  const sign = additive(new MeshBasicMaterial({ map: mapped.map }));
  return [
    { material: plain, colors: false },
    { material: mapped, colors: false },
    { material: painted, colors: false },
    { material: room, colors: true },
    { material: sign, colors: false },
    { material: glassMaterial(), colors: false },
    { material: haloMaterial([1, 1]), colors: false },
    { material: poolMaterial(), colors: false },
  ];
}

export interface Night {
  group: Group;
  /** Shows the lens's backdrop for a compile (FilmScene's warm-up); it stays off until then, off the first frame's path. */
  warm(on: boolean): void;
  update(frame: FilmFrame, time: number, dt: number, camera: PerspectiveCamera, pointer: FilmState['pointer'], view: NightView, lensOut: FilmState['lens']): void;
  dispose(): void;
}

export function createNight(kit: ShopKit, locale: Locale): Night {
  const owned: Owned = [];
  const node = (n: string) => {
    const m = kit.nodes.get(n);
    if (!m) throw new Error(`The shop kit has no ${n}`);
    return m;
  };
  const group = new Group();
  group.name = 'night';
  const neutral = DRESSINGS.neutral;

  const make = (name: string, color: string): BakedMaterial => {
    const src = node(name);
    const material = own(owned, bakedMaterial(color, kit.lightMap, kit.k));
    const mesh = new Mesh(src.geometry, material);
    mesh.position.copy(src.position);
    mesh.quaternion.copy(src.quaternion);
    mesh.name = name;
    group.add(mesh);
    return material;
  };
  for (const [name, color] of [
    ['plinth', neutral.trim],
    ['shell', neutral.facade],
    ['facade', neutral.facade],
    ['sign_board', neutral.facade],
    ['pilasters', neutral.trim],
    ['cornice', neutral.trim],
    ['window_frame', neutral.trim],
    ['door', neutral.trim],
    ['door_frame', neutral.trim],
    ['shutter_door', neutral.trim],
  ] as const)
    make(name, color).userData.ambient.value.copy(NIGHT_AMBIENT);
  const awning = make('awning', '#ffffff');
  awning.map = own(owned, stripes(neutral.awning[0], neutral.awning[1]));
  awning.userData.ambient.value.copy(NIGHT_AMBIENT);
  const interior = make('interior', '#ffffff');
  interior.vertexColors = true;
  interior.userData.ambient.value.copy(ROOM_ON).multiplyScalar(0.06);
  // Closed for the night, but the window is lit: its shutter is rolled up (hidden in its box), the door's is down.

  /* The sign, in the visitor's language: the painted board, its softly lit letters and their halo. */
  const art = signArt('neutral', locale);
  const face = node('sign_face');
  const paint = own(owned, bakedMaterial('#ffffff', kit.lightMap, kit.k));
  paint.map = art.paint;
  paint.transparent = true;
  paint.userData.ambient.value.copy(NIGHT_AMBIENT).multiplyScalar(2.5);
  const paintMesh = new Mesh(face.geometry, paint);
  paintMesh.renderOrder = 1;
  const coreColor = new Color(LIT_CORE).multiplyScalar(SIGN_LEVEL);
  const core = own(owned, additive(new MeshBasicMaterial({ map: art.core, color: new Color(0, 0, 0) })));
  const coreMesh = new Mesh(face.geometry, core);
  coreMesh.renderOrder = 2;
  face.geometry.computeBoundingBox();
  const box = face.geometry.boundingBox!;
  const haloGeo = own(owned, new PlaneGeometry(HALO_PLANE.w, HALO_PLANE.h));
  // PlaneGeometry's v runs up; the canvas texture is not flipped, so flip the plane's v.
  const uv = haloGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  const signHaloColor = new Color(neutral.sign.glow).multiplyScalar(SIGN_GLOW.lit.halo * 6 * SIGN_LEVEL);
  const signHalo = own(owned, additive(new MeshBasicMaterial({ map: art.halo, color: new Color(0, 0, 0) })));
  const signHaloMesh = new Mesh(haloGeo, signHalo);
  signHaloMesh.position.set((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.max.z + 0.004);
  signHaloMesh.renderOrder = 3;
  group.add(paintMesh, coreMesh, signHaloMesh);

  /* The window: glass, a halo around it and its light on the pavement. */
  const glass = own(owned, glassMaterial());
  glass.uniforms.uAspect.value = WINDOW.w / WINDOW.h;
  const pane = new Mesh(node('window_screen').geometry, glass);
  pane.renderOrder = 2;
  group.add(pane);

  const haloGeom = own(owned, new PlaneGeometry(WINDOW.w + 4, WINDOW.h + 4));
  const halo = own(owned, haloMaterial([WINDOW.w / 2, WINDOW.h / 2]));
  const haloMesh = new Mesh(haloGeom, halo);
  haloMesh.position.set(WINDOW.x, WINDOW.y, WINDOW.z + 0.05);
  haloMesh.renderOrder = 3;
  group.add(haloMesh);

  const plinth = node('plinth').geometry;
  plinth.computeBoundingBox();
  const plinthBox = plinth.boundingBox!;
  const spillDepth = Math.max(plinthBox.max.z - FACADE_Z, 0.4);
  const spillGeo = own(owned, new PlaneGeometry(WINDOW.w * 1.9, spillDepth * 2));
  const pool = own(owned, poolMaterial());
  const spill = new Mesh(spillGeo, pool);
  spill.rotation.x = -Math.PI / 2;
  spill.position.set(WINDOW.x, plinthBox.max.y + 0.004, FACADE_Z + spillDepth);
  group.add(spill);

  /* The lens's backdrop: the ground under the shop and a wall far behind it, drawn only inside the lens. */
  const backdrop = own(owned, lensBackdropMaterial());
  const groundGeo = own(owned, new PlaneGeometry(60, 40));
  const ground = new Mesh(groundGeo, backdrop);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, 0, 0);
  ground.renderOrder = -1;
  const wallGeo = own(owned, new PlaneGeometry(60, 30));
  const wall = new Mesh(wallGeo, backdrop);
  wall.position.set(0, 10, -7);
  wall.renderOrder = -1;
  ground.visible = wall.visible = false;
  let backdropReady = false;
  group.add(ground, wall);

  /* The warm light (ambient interaction, not story state: it eases on its own clock). */
  const light = { point: new Vector3(WINDOW.x, WINDOW.y + 0.6, FACADE_Z), strength: 0 };
  const target = new Vector3();
  const ray = new Vector3();

  /* The lens's focus (NDC) and its goal, stepped on the lens's own clock. */
  const focus = { x: 0, y: 0 };
  const goal: LensGoal = { x: 0, y: 0, rate: LENS.homeRate };
  const input: LensInput = { x: 0, y: 0, kind: 'mouse', at: 0 };
  /** When the shop first drew (performance.now): it lights up from there. */
  let litFrom = -1;
  /** The lens is smaller at rest (no pointer, or a finger gone idle): the lit shop reads first. */
  let lensSize = LENS_REST;

  return {
    group,
    warm(on) {
      ground.visible = wall.visible = on;
      if (on) backdropReady = true;
    },
    update(frame, time, dt, camera, pointer, view, lensOut) {
      const now = performance.now();
      if (frame.crossed) {
        blueprintLens.on.value = 0;
        lensOut.on = 0;
        return;
      }
      if (litFrom < 0) litFrom = now;
      // The shop lights up like a neon striking as the wireframe loader hands over (ambient, its own clock).
      const lit = ignite((now - litFrom) / 1000);
      interior.userData.ambient.value.copy(ROOM_ON).multiplyScalar(0.06 + 0.94 * lit);
      core.color.copy(coreColor).multiplyScalar(lit);
      signHalo.color.copy(signHaloColor).multiplyScalar(lit);
      pool.uniforms.uStrength.value = 0.35 * lit;

      glass.uniforms.uTime.value = time;
      glass.uniforms.uSheen.value = frame.sheen;
      glass.uniforms.uGlow.value = frame.glass;
      halo.uniforms.uStrength.value = frame.halo * lit;

      // The blueprint lens: the focus heads for the cursor, or drifts toward the last touch and home when idle.
      if (pointer.active) {
        input.x = pointer.x;
        input.y = pointer.y;
        input.kind = pointer.kind;
        input.at = pointer.at;
      }
      lensGoal(pointer.active ? input : null, now, goal);
      stepLens(focus, goal, dt);
      const on = frame.lens * lit;
      const resting = goal.rate === LENS.homeRate;
      lensSize += ((resting ? LENS_REST : 1) - lensSize) * (1 - Math.exp(-dt * 4));
      const radius = lensRadius(view) * lensSize;
      const sx = view.width * view.dpr;
      const sy = view.height * view.dpr;
      blueprintLens.on.value = on;
      blueprintLens.radius.value = radius * view.dpr;
      blueprintLens.point.value.set(((focus.x + 1) / 2) * sx, ((focus.y + 1) / 2) * sy);
      // The finger's trail: a stroke from its newest point back to its oldest still alive, thinning with age.
      const head = pointer.trail[pointer.trailHead];
      let tail = head;
      for (let k = 1; k < pointer.trail.length; k++) {
        const t = pointer.trail[(pointer.trailHead - k + pointer.trail.length) % pointer.trail.length];
        if (trailStrength(now - t.at) > 0) tail = t;
      }
      const touch = pointer.kind === 'touch';
      const trailR = radius * view.dpr * 0.5;
      blueprintLens.trailHead.value.set(((head.x + 1) / 2) * sx, ((head.y + 1) / 2) * sy, touch ? trailR * trailStrength(now - head.at) : 0);
      blueprintLens.trailTail.value.set(((tail.x + 1) / 2) * sx, ((tail.y + 1) / 2) * sy, touch ? trailR * trailStrength(now - tail.at) : 0);
      ground.visible = wall.visible = backdropReady && on > 0.001;
      lensOut.x = focus.x;
      lensOut.y = focus.y;
      lensOut.radius = radius;
      lensOut.on = on;

      if (pointer.active) {
        // A ray from the camera through the finger or cursor, onto the facade plane.
        ray.set(pointer.x, pointer.y, 0.5).unproject(camera).sub(camera.position).normalize();
        const t = (FACADE_Z - camera.position.z) / (ray.z || -1e-3);
        if (t > 0) target.copy(camera.position).addScaledVector(ray, t);
        target.x = MathUtils.clamp(target.x, -3.2, 3.2);
        target.y = MathUtils.clamp(target.y, -0.4, 3.8);
        target.z = FACADE_Z;
      } else {
        target.set(Math.sin(time * 0.33) * 1.8, 1.7 + Math.sin(time * 0.47) * 0.7, FACADE_Z);
      }
      target.lerp(ray.set(WINDOW.x, WINDOW.y, FACADE_Z), frame.pull);
      light.point.lerp(target, 1 - Math.exp(-dt * 5));
      light.strength = MathUtils.lerp(light.strength, MathUtils.lerp(1.25, 2.0, frame.pull), 1 - Math.exp(-dt * 2));
      cursorLight.point.value.copy(light.point);
      cursorLight.radius.value = MathUtils.lerp(1.7, 2.8, frame.pull);
      cursorLight.source.value.copy(light.point).add(ray.set(0, 1.4, 3.2));
      cursorLight.color.value.copy(WARM).multiplyScalar(light.strength);
    },
    dispose() {
      cursorLight.color.value.setRGB(0, 0, 0);
      blueprintLens.on.value = 0;
      for (const d of owned) d.dispose();
    },
  };
}
