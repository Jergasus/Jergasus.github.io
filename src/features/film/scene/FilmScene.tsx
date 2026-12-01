'use client';

import { Suspense, use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot, useFrame, useThree, type ReconcilerRoot, type RootState } from '@react-three/fiber';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  NeutralToneMapping,
  SRGBColorSpace,
  Scene,
  TextureLoader,
  Vector3,
  type Material,
  type PerspectiveCamera,
  type Texture,
} from 'three';
import type { ProjectSlug } from '@/content/projects';
import { BEATS, FIRST_CASE } from '@/content/story';
import type { Locale } from '@/i18n/routing';
import { ErrorBoundary } from '@/features/stage/ErrorBoundary';
import { cursorLight } from '@/features/stage/scene/bakedMaterial';
import { forgetFailedLoads, loadShop, type ShopKit } from '@/features/stage/scene/kit';
import { TIER_SETTINGS, type LiveTier } from '@/features/stage/tier';
import { applyChrome } from '../chrome';
import { dampDisarm, disarmTarget } from '../explore';
import { HUB, darkSlot, frontCorners, pickable } from '../hub';
import { applyHubOverlay } from '../hubOverlay';
import { applyHud } from '../hud';
import { createPerfMonitor } from '../perfMonitor';
import { damp } from '../progress';
import { filmMedia, type CaseMedia } from '../media';
import { requestReturn } from '../shopStore';
import { facingPose, shopFrameAt, storyOf, type Story } from '../shopTimeline';
import { filmState } from '../state';
import { frameAt, type Layout } from '../timeline';
import { createExplore } from './Explore';
import { createBuild, type Shot } from './Build';
import { applyCamera } from './Camera';
import { createDive } from './Dive';
import { createNight, nightPrograms } from './Night';
import { createOutside } from './Outside';
import { PAPER_BG, createPaper } from './Paper';
import { loadStreet } from './Street';

/*
 * The film's one 3D scene (spec §6), fixed behind the page and lazy-loaded by
 * Film.tsx. It drives an R3F root directly (as the stage did: <Canvas> would
 * register the whole THREE namespace and defeat tree-shaking). Each frame it
 * damps p toward the scroll's exact progress (the only damped value), takes
 * the timeline's frame at p and hands it to the beats: Night, Dive, Build,
 * Explore and the Camera, then Outside (act 2: out of the window and over
 * the plaza, its venue behind `createHubVenue`). The featured cases are data
 * (story.ts). The venue's kit loads lazily, as beat 4 plays. On the plaza the
 * scene also damps the 2D pan (interaction state, never story state), writes
 * each slot's front on screen (picking, the overlay) and runs the dark
 * stall's idle flicker.
 */

/** How fast p catches up with the scroll (the spike's cinematic lag). */
const LAG = 4.2;
const NIGHT_BG = new Color('#03050b');
const BLUE_BG = new Color('#020714');
const ALIVE = BEATS.find((b) => b.id === 'alive')!;
const EXIT_FROM = BEATS.find((b) => b.id === 'exit')!.from;
/** Act 2's venue loads once the film is half way through beat 4 (or a deep link lands past it). */
const OUTSIDE_LOAD_AT = ALIVE.from + 0.5 * (ALIVE.to - ALIVE.from);
/** How fast the drawn pan catches up with the asked one. */
const PAN_LAG = 9;
/** The dark stall's dead sign tries to start after this long idle on the plaza (ms), then every FLICKER_EVERY. */
export const IDLE_FLICKER_MS = 4000;
const FLICKER_EVERY = 5.5;
/** A neon trying to start: a few stutters (0..1 over ~1.4 s), then dark again. */
function neonTry(t: number): number {
  if (t < 0 || t > 1.4) return 0;
  const bursts = [
    [0.0, 0.07],
    [0.16, 0.2],
    [0.32, 0.52],
    [0.6, 0.64],
    [0.78, 1.25],
  ] as const;
  for (const [a, b] of bursts) if (t >= a && t <= b) return t > 0.78 ? 0.85 * (1 - (t - 0.78) / 0.6) : 0.55 + 0.45 * Math.sin(t * 90) ** 2;
  return 0;
}
const PICKABLE = pickable(HUB);
/**
 * The arrival's pan hint (review fix 8): once per visit, a moment after the plaza comes up and only if the
 * visitor has not panned, the camera drifts toward the nearest wing and back, wordless and decorative.
 */
const PEEK = { after: 0.9, length: 2.4, reach: { mobile: 1.9, desktop: 1.2 }, release: 10 } as const;
const firstWing = PICKABLE.find((s) => s.rotY !== 0);
const PEEK_SIDE = firstWing ? Math.sign(firstWing.x - darkSlot(HUB).x) || -1 : -1;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** How fast a story's drawn progress catches up with its scroll (as the film's p). */
const STORY_LAG = LAG;
/**
 * The camera's fly to a stall and back over the plaza (owner: "make it feel great"): one eased move, its
 * position along a gentle arc and its turn a slerp, over FLY_S seconds (at once with reduced motion).
 */
export const FLY_S = 1.05;
/** Ease in and out, a long soft landing (the camera arrives, it does not stop). */
const flyEase = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** A return from inside a story's build (Esc, "← plaza", Back mid-story) cuts out to its stall under a short warm flash (s). */
const CUT_FLASH_S = 0.45;
const FRONTS = PICKABLE.map((s) => frontCorners(s).map((c) => new Vector3(...c)));

/* ---------------------------------------------------------------- assets */

interface LoadedShot extends Shot {
  media: CaseMedia;
}

const shotPromises = new Map<string, Promise<LoadedShot>>();
const failedShots = new Set<string>();

/** A featured case's shot for a layout (scripts/capture-shots.ts), once per session. */
function loadShot(slug: ProjectSlug, layout: Layout): Promise<LoadedShot> {
  const key = `${slug}:${layout}`;
  let promise = shotPromises.get(key);
  if (!promise) {
    const media = filmMedia(slug, layout);
    promise = new TextureLoader().loadAsync(media.image).then((texture: Texture) => {
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      return { texture, slices: media.slices, media };
    });
    promise.catch(() => failedShots.add(key));
    shotPromises.set(key, promise);
  }
  return promise;
}

// This chunk loads as the film starts: ask for the shop and the shot right away, not once React
// has mounted the scene (both are cached promises, and a failure is retried on the next mount).
loadShop().catch(() => undefined);
loadShot(FIRST_CASE, filmState.layout).catch(() => undefined);

function forgetFailedShots() {
  for (const key of failedShots) shotPromises.delete(key);
  failedShots.clear();
}

/* ---------------------------------------------------------------- the world */

interface World {
  update(state: RootState, dt: number): void;
  resize(width: number, height: number, dpr: number): void;
  dispose(): void;
}

function createWorld(kit: ShopKit, shot: LoadedShot, layout: Layout, locale: Locale, state: RootState): World {
  const { scene, gl } = state;
  const camera = state.camera as PerspectiveCamera;
  scene.background = NIGHT_BG.clone();
  const night = createNight(kit, locale);
  const build = createBuild(layout, shot);
  const dive = createDive(camera);
  const explore = createExplore(layout);
  const outside = createOutside(kit, locale);
  // The paper build (Task 3's), for the stories that unfold (their shot comes in as the story starts).
  const paper = createPaper();
  scene.add(night.group, build.group, outside.group, paper.group, explore.mesh, camera);

  // The night's programs now; the dive's and the build's right after the first frame (warm), so
  // the lit shop shows as soon as it can and the blueprint still never compiles mid-dive.
  gl.compile(scene, camera);
  const overlay = camera.getObjectByName('passage');
  let warmed = false;
  const warm = () => {
    warmed = true;
    const nightShown = night.group.visible;
    night.group.visible = true;
    build.showAll(true);
    if (overlay) overlay.visible = true;
    // Parallel where the GPU can (KHR_parallel_shader_compile); it collects what to compile right away.
    gl.compileAsync(scene, camera).catch(() => undefined);
    build.showAll(false);
    night.group.visible = nightShown;
    if (overlay) overlay.visible = false;
    // Upload the shot now too, not on the frame the first piece appears (right after the flash).
    gl.initTexture(shot.texture);
  };

  const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
  let resumes = filmState.resumes;
  const size = { width: 1, height: 1 };
  /** The pointer over the built page, -1..1 each way from its centre (beat 4's disarm leans toward it). */
  const tilt = { x: 0, y: 0 };
  let fpsTimer = 0;
  /** The case the fly build shows (the film's first, or a story's that flies in), and the one loading. */
  let buildSlug: ProjectSlug = FIRST_CASE;
  let loadingBuild: string | null = null;
  /** The paper page's case and layout (`slug:layout`), once asked for. */
  let paperKey = '';
  /** The camera's fly to a stall or back (FLY_S): where it left from, and how far into it (s). */
  const flyFrom = { position: new Vector3(), target: new Vector3(), fov: 40 };
  const flyTo = new Vector3();
  const flyLook = new Vector3();
  const forward = new Vector3();
  /** When the fly started (ms, wall clock: a slow frame never stretches it past its second). */
  let flyStart = 0;
  /** When the fly was asked for (ms): its wall-clock length is reported (filmState.shop.flyMs). */
  let flyBegan = 0;
  /** The story last drawn, and whether its camera was past the glass (in the build's own space). */
  let lastStory: Story | null = null;
  let lastInside = false;
  /** The cut's flash, s left (CUT_FLASH_S down to 0). */
  let cutFlash = 0;
  const facing = { position: [0, 0, 0] as [number, number, number], target: [0, 0, 0] as [number, number, number], fov: 40, roll: 0 };
  /** Act 2's lazy venue: asked for once. */
  let streetAsked = false;
  /** Compiles what just arrived (shown once, out of sight of nothing: the renderer only collects programs). */
  const precompile = () => {
    const shown = outside.group.visible;
    outside.showAll(true);
    gl.compileAsync(scene, camera).catch(() => undefined);
    outside.showAll(false);
    outside.group.visible = shown;
  };
  const precompilePaper = () => {
    paper.showAll(true);
    gl.compileAsync(scene, camera).catch(() => undefined);
    paper.showAll(false);
  };
  const corner = new Vector3();
  /** When the current idle flicker cycle started (s, scene clock), -1 while not idle; when the plaza came up (ms). */
  let idleFrom = -1;
  let hubSince = -1;
  /** How far into the arrival's peek (s of frame time, so a janky frame never skips it), -1 when none is playing. */
  let peekAge = -1;
  const fpsBox = new URLSearchParams(location.search).has('fps') ? document.querySelector<HTMLElement>('[data-film-fps]') : null;

  return {
    update(root, rawDt) {
      const dt = Math.min(rawDt, 0.1);
      const time = root.clock.elapsedTime;

      // The runtime monitor: ~2 s under 40 fps drops to lite (fewer effects, DPR 1).
      if (resumes !== filmState.resumes) {
        resumes = filmState.resumes;
        monitor.resume();
      }
      monitor.sample(rawDt * 1000);
      filmState.fps = monitor.fps();
      if (!filmState.lite && !filmState.holdTier && monitor.shouldDowngrade()) {
        filmState.lite = true;
        root.setDpr(1);
      }

      // Once the lit shop is on screen (ready): the programs the dive and the build will need.
      if (!warmed && filmState.ready) warm();

      // A stall's story: which, and how its site builds (its data).
      const shop = filmState.shop;
      const story = shop.slug ? storyOf(shop.slug) : null;

      // The fly build's page: the film's first case, or a story's that flies in; a rotated phone builds the
      // other layout's page once its shot is in.
      const wanted = filmState.layout;
      const flySlug = story?.build === 'fly' ? story.slug : FIRST_CASE;
      const buildKey = `${flySlug}:${wanted}`;
      if ((wanted !== build.layout || flySlug !== buildSlug) && loadingBuild !== buildKey) {
        loadingBuild = buildKey;
        loadShot(flySlug, wanted)
          .then((s) => {
            if (filmState.layout !== wanted) return;
            gl.initTexture(s.texture);
            build.setLayout(wanted, s);
            buildSlug = flySlug;
            explore.setLayout(wanted);
          })
          .catch(() => undefined)
          .finally(() => {
            if (loadingBuild === buildKey) loadingBuild = null;
          });
      }

      // A story that unfolds as paper: its sheet folded blank at once, its print as soon as its shot is in.
      if (story?.build === 'paper') {
        const key = `${story.slug}:${build.layout}`;
        if (paperKey !== key) {
          paperKey = key;
          const layout = build.layout;
          paper.setBlank(layout, filmMedia(story.slug, layout).slices);
          precompilePaper();
          loadShot(story.slug, layout)
            .then((s) => {
              if (paperKey !== key) return;
              gl.initTexture(s.texture);
              paper.setShot(layout, s);
              filmState.loaded.story = story.slug;
            })
            .catch(() => undefined);
        }
      }

      // Act 2's venue, lazily: as beat 4 plays (or a deep link lands past it).
      if (!streetAsked && Math.max(filmState.p, filmState.target) >= OUTSIDE_LOAD_AT) {
        streetAsked = true;
        loadStreet()
          .then((kit) => {
            outside.setVenue(kit, HUB, NIGHT_BG);
            filmState.loaded.street = true;
            precompile();
          })
          .catch(() => {
            // Given up for the session (no retry every frame): the venue is dressing, not story,
            // and without it the plaza is the lead shop in the dark, its slots still chosen by tap.
          });
      }

      // p, the only damped value: a deep link or the first frame snaps.
      if (filmState.snap) {
        filmState.p = filmState.target;
        filmState.snap = false;
      } else {
        filmState.p = damp(filmState.p, filmState.target, LAG, dt);
      }
      // In a story, its own progress q is the damped one, and the frame is the story's.
      if (story) {
        if (shop.snap) {
          shop.q = shop.target;
          shop.snap = false;
        } else shop.q = damp(shop.q, shop.target, STORY_LAG, dt);
      }
      const frame = story ? shopFrameAt(story.slug, shop.q, build.layout, filmState.frame) : frameAt(filmState.p, build.layout, filmState.frame);

      (scene.background as Color).copy(frame.crossed ? BLUE_BG : frame.paper ? PAPER_BG : NIGHT_BG);
      // The night shop is beats 1-2's; from the exit on (and in every story), its place is the lead client's shop (Outside).
      const nightOn = !frame.shop && !frame.crossed && frame.p < EXIT_FROM;
      night.group.visible = nightOn;

      // The plaza's 2D pan: damped toward what the input asked, laid over the frame's camera as the hub comes in.
      const hubState = filmState.hub;
      hubState.pan.x = damp(hubState.pan.x, hubState.target.x, PAN_LAG, dt);
      hubState.pan.z = damp(hubState.pan.z, hubState.target.z, PAN_LAG, dt);
      // The arrival's peek: once, if the visitor has not panned yet; any pan ends it.
      if (!hubState.hinted && !hubState.playing && !hubState.panned && hubSince >= 0 && frame.hub >= 0.5 && filmState.live === null && performance.now() - hubSince > PEEK.after * 1000) {
        hubState.playing = true;
        peekAge = reducedMotion() ? -1 : 0;
      } else if (peekAge >= 0) peekAge += dt;
      // A pan during the peek never snaps it away: it eases out (~300 ms) under the finger, the pan on top.
      if (hubState.panned && peekAge >= 0) peekAge = -1;
      const peekT = peekAge < 0 ? 1 : peekAge / PEEK.length;
      if (peekT >= 1) peekAge = -1;
      hubState.peek = peekAge >= 0 ? PEEK_SIDE * PEEK.reach[build.layout] * Math.sin(Math.PI * peekT) ** 2 : damp(hubState.peek, 0, PEEK.release, dt);
      if (hubState.playing && peekAge < 0 && hubState.peek === 0) {
        hubState.playing = false;
        hubState.hinted = true;
      }
      // A fly asked for (into a story, or back over the plaza): it leaves from the camera as last drawn. Back
      // from inside a story's build, it leaves from in front of its stall instead (never through its walls),
      // the cut out to there hidden under a short warm flash, as a pass through its window would be.
      if (shop.fly) {
        flyFrom.position.copy(camera.position);
        flyFrom.fov = camera.fov;
        // What it was looking at: where its view meets the ground (eye height), or a point ahead.
        camera.getWorldDirection(forward);
        const reach = forward.y < -0.05 ? (camera.position.y - 1.7) / -forward.y : 15;
        flyFrom.target.copy(camera.position).addScaledVector(forward, Math.min(Math.max(reach, 2), 60));
        if (shop.fly === 'out' && lastStory && lastInside) {
          facingPose(lastStory.slot, build.layout, facing);
          flyFrom.position.fromArray(facing.position);
          flyFrom.target.fromArray(facing.target);
          cutFlash = reducedMotion() ? 0 : CUT_FLASH_S;
        }
        flyBegan = performance.now();
        flyStart = flyBegan - (reducedMotion() ? FLY_S * 1000 : 0);
        shop.fly = null;
        shop.flying = true;
      }
      if (story) {
        lastStory = story;
        lastInside = frame.crossed || frame.paper;
      }
      const panX = (hubState.pan.x + hubState.peek) * frame.hub;
      const panZ = hubState.pan.z * frame.hub;
      applyCamera(camera, frame, build.layout, size.width / size.height, time, panX, panZ);
      if (shop.flying) {
        // Eased from where it left to where the frame (and the pan) put it now, on a gentle arc. What it looks
        // at travels on the ground ahead of it, a little earlier than the camera itself: it turns toward where
        // it is going, and never noses into a wall on the way.
        const t = Math.min((performance.now() - flyStart) / (FLY_S * 1000), 1);
        const k = flyEase(t);
        const lift = Math.min(0.12 * flyFrom.position.distanceTo(camera.position), 1.4) * Math.sin(Math.PI * k);
        camera.position.lerpVectors(flyFrom.position, camera.position, k);
        camera.position.y += lift;
        flyTo.set(frame.camera.target[0] + panX, frame.camera.target[1], frame.camera.target[2] + panZ);
        flyLook.lerpVectors(flyFrom.target, flyTo, flyEase(Math.min(t * 1.3, 1)));
        camera.lookAt(flyLook);
        const fov = flyFrom.fov + (camera.fov - flyFrom.fov) * k;
        if (fov !== camera.fov) {
          camera.fov = fov;
          camera.updateProjectionMatrix();
        }
        if (t >= 1) {
          shop.flying = false;
          shop.flyMs = performance.now() - flyBegan;
        }
      }
      camera.updateMatrixWorld();
      camera.position.toArray(filmState.eye);
      if (nightOn) night.update(frame, time, dt, camera, filmState.pointer);
      else if (frame.shop || frame.p >= EXIT_FROM) cursorLight.color.value.setRGB(0, 0, 0);
      // Scrolled past the end of a story (its way out played): back to the plaza.
      if (story && !shop.returning && !shop.flying && shop.q >= 0.999 && shop.target >= 0.999) requestReturn();

      // On the plaza: each slot's front on screen (the tap, the hover, the overlay), and the idle flicker.
      if (frame.hub > 0) {
        for (let i = 0; i < FRONTS.length; i++) {
          const q = hubState.quads[i];
          let depth = 0;
          for (let c = 0; c < 4; c++) {
            corner.copy(FRONTS[i][c]);
            depth += corner.distanceTo(camera.position) / 4;
            corner.project(camera);
            q.pts[2 * c] = ((corner.x + 1) / 2) * size.width;
            q.pts[2 * c + 1] = ((1 - corner.y) / 2) * size.height;
            if (corner.z > 1) depth = -1e9;
          }
          q.depth = depth > 0 ? depth : -1;
        }
      } else {
        for (const q of hubState.quads) q.depth = -1;
      }
      // Idle: nothing done since the plaza came up (or since the last input, whichever is later).
      const now = performance.now();
      if (frame.hub < 0.5) hubSince = -1;
      else if (hubSince < 0) hubSince = now;
      const idle = frame.hub >= 0.5 && filmState.live === null && now - Math.max(hubState.idleAt, hubSince) >= IDLE_FLICKER_MS;
      if (!idle) idleFrom = -1;
      else if (idleFrom < 0) idleFrom = time;
      const cycle = idleFrom < 0 ? -1 : (time - idleFrom) % FLICKER_EVERY;
      const flicker = cycle < 0 ? 0 : neonTry(cycle);
      if (flicker > 0 && hubState.flicker === 0) hubState.flickers++;
      hubState.flicker = flicker;
      if (cutFlash > 0) {
        // As strong as the film's own crossings at its start (≥ 0.9), so the cut never shows.
        frame.passage = Math.max(frame.passage, 0.95 * Math.pow(cutFlash / CUT_FLASH_S, 1.5));
        cutFlash = Math.max(cutFlash - dt, 0);
      }
      dive.update(frame, time, camera, filmState.lite);

      // Beat 4's disarm: interaction state, damped on the scene's clock (never story state).
      const target = disarmTarget({ hover: filmState.hover, held: filmState.hold, explore: frame.explore });
      const first = frame.exploreCase === 0;
      // Not explorable (or the site is open): snapped to 0, so a reverse scroll into the build is exact at once.
      filmState.disarm = filmState.live || frame.explore < 0.5 ? 0 : dampDisarm(filmState.disarm, target, dt);
      const rect = filmState.pageRect;
      const pointer = filmState.pointer;
      if (rect.width > 0 && pointer.active) {
        const px = ((pointer.x + 1) / 2) * size.width;
        const py = ((1 - pointer.y) / 2) * size.height;
        tilt.x = Math.max(-1, Math.min(1, (px - rect.x - rect.width / 2) / (rect.width / 2)));
        tilt.y = Math.max(-1, Math.min(1, (py - rect.y - rect.height / 2) / (rect.height / 2)));
      }
      // The disarm parts beat 4's built page into its layers; on beat 5's paper page it lifts the flaps.
      const disarm = filmState.disarm;
      build.update(frame, time, camera, filmState.lite, first ? disarm : 0, tilt);
      paper.update(frame, first ? 0 : disarm, time);
      outside.update(frame, time, camera, filmState.lite, frame.hub >= 0.5 ? hubState.hover : -1, flicker, story?.slot ?? null);
      explore.update(frame, time, filmState.hover, disarm, camera, size, filmState.pageRect);

      // Beat 3's blueprint HUD: where its labels point, then the labels themselves (a DOM overlay).
      const hudDisarm = first ? disarm : 0;
      let hud = hudDisarm > 0.001;
      for (let i = 0; i < frame.hud.length; i++) hud ||= frame.hud[i] > 0;
      if (hud) build.anchors(camera, size, filmState.hudAnchors);
      else filmState.hudAnchors.fill(Number.NaN);
      applyHud(frame, hudDisarm, build.layout, size, filmState.hudAnchors);

      // The chrome follows the frame (written only when it changes), and the plaza's overlay its fronts.
      applyChrome(frame);
      applyHubOverlay(frame.hub);

      filmState.frames++;
      const calls = gl.info.render.calls;
      filmState.drawCalls = calls;
      filmState.maxDrawCalls = Math.max(filmState.maxDrawCalls, calls);
      fpsTimer += rawDt;
      if (fpsBox && fpsTimer > 0.5) {
        fpsTimer = 0;
        fpsBox.textContent = `${Math.round(filmState.fps)} fps · ${calls} dc · p ${filmState.p.toFixed(3)} · ${filmState.lite ? 'lite' : filmState.tier}`;
      }
    },
    resize(width, height, dpr) {
      size.width = width;
      size.height = height;
      build.resize(height, dpr, width / height);
    },
    dispose() {
      dive.dispose();
      scene.remove(night.group, build.group, outside.group, paper.group, explore.mesh, camera);
      night.dispose();
      build.dispose();
      paper.dispose();
      outside.dispose();
      explore.dispose();
    },
  };
}

/**
 * The night's programs, compiled while the shop and the shot still download
 * (the Suspense fallback): the GPU links them in parallel with the network, so
 * the first frame does not wait for it. Its throwaway materials are kept until
 * the world exists (a program is freed with its last material).
 */
let warmMaterials: Material[] = [];
function releaseWarmMaterials() {
  for (const m of warmMaterials) m.dispose();
  warmMaterials = [];
}

function Prewarm() {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  useLayoutEffect(() => {
    if (warmMaterials.length) return;
    const scene = new Scene();
    const triangle = (colors: boolean) => {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
      g.setAttribute('normal', new BufferAttribute(new Float32Array(9), 3));
      if (colors) g.setAttribute('color', new BufferAttribute(new Float32Array(12), 4));
      return g;
    };
    const plain = triangle(false);
    const colored = triangle(true);
    for (const { material, colors } of nightPrograms()) {
      warmMaterials.push(material);
      scene.add(new Mesh(colors ? colored : plain, material));
    }
    try {
      gl.compile(scene, camera);
    } catch {
      // Only a head start: the real compile reports any error.
    }
    plain.dispose();
    colored.dispose();
  }, [gl, camera]);
  return null;
}

/** Inside the Suspense boundary: its first frame is the first frame with the shop in it. */
function FilmWorld({ locale, onReady }: { locale: Locale; onReady: () => void }) {
  const [layout] = useState(() => filmState.layout);
  // Both at once: the shot must not wait for the shop to arrive before it starts loading.
  const shotLoad = loadShot(FIRST_CASE, layout);
  const kit = use(loadShop());
  const shot = use(shotLoad);
  const get = useThree((s) => s.get);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const world = useRef<World | null>(null);
  const announced = useRef(false);
  const readyFrame = useRef(0);

  useLayoutEffect(() => {
    const w = createWorld(kit, shot, layout, locale, get());
    world.current = w;
    releaseWarmMaterials();
    return () => {
      world.current = null;
      w.dispose();
    };
  }, [kit, shot, layout, locale, get]);

  useLayoutEffect(() => {
    world.current?.resize(size.width, size.height, dpr);
  }, [size.width, size.height, dpr]);

  useEffect(() => () => cancelAnimationFrame(readyFrame.current), []);

  useFrame((state, dt) => {
    world.current?.update(state, dt);
    if (!announced.current) {
      announced.current = true;
      readyFrame.current = requestAnimationFrame(onReady);
    }
  });
  return null;
}

export interface FilmSceneProps {
  tier: LiveTier;
  locale: Locale;
  active: boolean;
  onReady: () => void;
  onError: () => void;
}

type Size = RootState['size'];

function present(root: ReconcilerRoot<HTMLCanvasElement>, size: Size, props: FilmSceneProps) {
  const { tier, locale, active, onReady, onError } = props;
  const settings = TIER_SETTINGS[tier];
  root
    .configure({
      size,
      dpr: filmState.lite ? 1 : settings.dpr,
      frameloop: active ? 'always' : 'never',
      gl: { antialias: settings.antialias, alpha: false, powerPreference: 'high-performance', toneMapping: NeutralToneMapping },
      camera: { fov: 45, near: 0.03, far: 420, position: [0, 2, 20] },
    })
    .catch(onError);
  try {
    root.render(
      <ErrorBoundary onError={onError}>
        <Suspense fallback={<Prewarm />}>
          <FilmWorld locale={locale} onReady={onReady} />
        </Suspense>
      </ErrorBoundary>,
    );
  } catch {
    onError();
  }
}

/** The film's canvas (Film.tsx mounts it lazily); `active` false stops the frame loop (hidden tab). */
export default function FilmScene(props: FilmSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<ReconcilerRoot<HTMLCanvasElement> | null>(null);
  const sizeRef = useRef<Size | null>(null);
  const propsRef = useRef(props);

  useEffect(() => {
    propsRef.current = props;
    if (rootRef.current && sizeRef.current) present(rootRef.current, sizeRef.current, props);
  });

  // The loop starts drawing again (tab shown, film back in view): the perf monitor warms up anew.
  const { active } = props;
  useEffect(() => {
    if (active) filmState.resumes++;
  }, [active]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // A fresh canvas per mount (StrictMode mounts twice; an R3F root is created once per canvas).
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    host.append(canvas);
    const root = createRoot(canvas);
    rootRef.current = root;
    filmState.canvas = true;
    // A lost GL context leaves a frozen frame: hand the page back to the calm version.
    const onContextLost = () => propsRef.current.onError();
    canvas.addEventListener('webglcontextlost', onContextLost);
    const measure = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      sizeRef.current = { width: rect.width, height: rect.height, top: 0, left: 0 };
      present(root, sizeRef.current, propsRef.current);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    measure();
    return () => {
      canvas.removeEventListener('webglcontextlost', onContextLost);
      observer.disconnect();
      rootRef.current = null;
      filmState.canvas = false;
      root.unmount();
      releaseWarmMaterials();
      canvas.remove();
      forgetFailedLoads();
      forgetFailedShots();
    };
  }, []);

  return <div ref={hostRef} style={{ width: '100%', height: '100%' }} />;
}
