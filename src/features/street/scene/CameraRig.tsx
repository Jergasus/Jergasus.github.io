'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { STOP_ORDER, stalls, type StallId } from '@/content/stalls';
import { framing, shiftXAt } from '../framing';
import { easeInOut, inspectPose, leanToward, screenCenter } from '../inspect';
import { arrived } from '../inspectStore';
import { CAMERA_STOPS, type Vec3 } from '../layout';
import { LOOK, lookGoal, rotateLook } from '../lookAround';
import { nearestStop, railT, writePose, type AnchorRect, type Pose } from '../rail';
import { streetState } from '../state';

/** Damping rate (1/s) for the walk: ~0.6 s to settle. */
const LAMBDA = 4;
/** Idle breathing: a 1.2 cm bob, so the street never looks frozen. */
const BREATH = { amplitude: 0.012, rate: 0.9 } as const;
/** Hover lean toward a stall (spec §8.3b): at most 2°, on the target only. */
const LEAN_MAX = (2 * Math.PI) / 180;
/** The flight into a stall's screen and back, seconds. */
const FLIGHT = 0.9;

/** Where the lean aims: each stall's screen (the counter, for stalls without one). */
const FOCUS = Object.fromEntries(stalls.map((s) => [s.id, screenCenter(s.id)])) as Record<StallId, Vec3>;

const { damp } = MathUtils;

/**
 * rail: the scroll walks the camera (damped). in: flying to a screen. held: at
 * the screen while its dialog is open. out: flying back to the live rail pose.
 */
type Mode = 'rail' | 'in' | 'held' | 'out';

const lerp3 = (out: Vector3, a: Vector3, b: Vec3, k: number) =>
  out.set(a.x + (b[0] - a.x) * k, a.y + (b[1] - a.y) * k, a.z + (b[2] - a.z) * k);

/**
 * Walks the camera with the scroll. Every frame it reads the stops' rects
 * (`[data-street-stop]`), turns them into the rail position (rail.ts) and the
 * pose for it, and damps toward it. Until the street is ready it snaps, so a
 * deep link or a reload mid-page starts at that stall (Review Focus 1). The
 * lens (framing.ts) widens on tall screens and shifts the picture away from
 * the stall card.
 *
 * Inspect (spec §8.3b): a hovered stall leans the view up to 2° toward it, on
 * the target like the look-around. `streetState.inspect` flies the camera
 * (ease in-out, 0.9 s; instant under reduced motion) to the stall's screen
 * with the lens centred, holds it there, and on close flies back to the live
 * rail pose; the rail damping is suspended meanwhile.
 */
export function CameraRig() {
  const anchors = useRef<(Element | null)[]>([]);
  const rects = useRef<AnchorRect[]>(STOP_ORDER.map(() => ({ top: 0, height: 0 })));
  const pose = useRef<Pose>({ position: [0, 0, 0], target: [0, 0, 0] });
  const position = useRef(new Vector3());
  const target = useRef(new Vector3());
  // Look-around: the damped yaw/pitch (radians) and scratch tuples for rotateLook.
  const turn = useRef({ yaw: 0, pitch: 0 });
  const eye = useRef<Vec3>([0, 0, 0]);
  const aim = useRef<Vec3>([0, 0, 0]);
  const turned = useRef<Vec3>([0, 0, 0]);
  const goalLook = useRef({ yaw: 0, pitch: 0 });
  // Hover lean: the damped offset and its goal.
  const lean = useRef({ yaw: 0, pitch: 0 });
  const goalLean = useRef({ yaw: 0, pitch: 0 });
  // Inspect flight: where it started, where it goes, how far along (0..1).
  const flight = useRef({
    mode: 'rail' as Mode,
    id: null as StallId | null,
    k: 0,
    fromPosition: new Vector3(),
    fromAim: new Vector3(),
    to: { position: [0, 0, 0] as Vec3, target: [0, 0, 0] as Vec3 },
  });
  // What the camera last showed (position without the bob, and the look-at point).
  const shown = useRef({ position: new Vector3(), aim: new Vector3() });
  const reduced = useRef<MediaQueryList | null>(null);
  // Lens state: what was last applied, and the framing for the current size.
  const lens = useRef({
    width: 0,
    height: 0,
    fov: 50,
    frameY: 0,
    shiftY: 0,
    wide: true,
    shiftX: 0,
    appliedX: Number.NaN,
    appliedY: Number.NaN,
  });

  useFrame((state, delta) => {
    if (anchors.current.length === 0) {
      anchors.current = STOP_ORDER.map((id) => document.querySelector(`[data-street-stop="${id}"]`));
    }
    const list = rects.current;
    for (let i = 0; i < list.length; i++) {
      const rect = anchors.current[i]?.getBoundingClientRect();
      list[i].top = rect?.top ?? 0;
      list[i].height = rect?.height ?? 0;
    }
    const t = railT(list, window.innerHeight);
    streetState.t = t;
    const stop = STOP_ORDER[nearestStop(t)];
    streetState.nearStall = stop === 'entrance' || stop === 'shrine' ? null : (stop as StallId);

    const { position: to, target: look } = writePose(t, CAMERA_STOPS, pose.current);
    const snap = !streetState.ready;
    const dt = Math.min(delta, 1 / 20);
    const p = position.current;
    const q = target.current;
    const camera = state.camera;
    const l = lens.current;
    const f = flight.current;
    const seenNow = shown.current;

    // Inspect: start a flight in (or to another stall) or back out.
    const want = streetState.inspect;
    if (want && !snap && (f.mode === 'rail' || f.mode === 'out' || f.id !== want)) {
      f.mode = 'in';
      f.id = want;
      f.k = 0;
      f.fromPosition.copy(seenNow.position);
      f.fromAim.copy(seenNow.aim);
      const goal = inspectPose(want, { aspect: state.size.width / state.size.height, fov: l.fov });
      f.to.position = goal.position;
      f.to.target = goal.target;
    } else if (!want && (f.mode === 'in' || f.mode === 'held')) {
      f.mode = 'out';
      f.k = 0;
      f.fromPosition.copy(seenNow.position);
      f.fromAim.copy(seenNow.aim);
    }
    const inspecting = f.mode === 'in' || f.mode === 'held';
    reduced.current ??= window.matchMedia('(prefers-reduced-motion: reduce)');
    // The flight keeps to its 0.9 s even on a slow frame rate (dt is clamped for damping, not for this):
    // the dialog opens on arrival and the frame loop stops behind it.
    const step = reduced.current.matches ? 1 : Math.min(delta, 0.25) / FLIGHT;

    if (snap) {
      p.set(to[0], to[1], to[2]);
      q.set(look[0], look[1], look[2]);
    } else if (f.mode === 'rail') {
      p.set(damp(p.x, to[0], LAMBDA, dt), damp(p.y, to[1], LAMBDA, dt), damp(p.z, to[2], LAMBDA, dt));
      q.set(damp(q.x, look[0], LAMBDA, dt), damp(q.y, look[1], LAMBDA, dt), damp(q.z, look[2], LAMBDA, dt));
    }

    // Look-around: a few degrees of yaw and pitch on the TARGET only, so the camera
    // stays on its rail. The pointer is only ever fed on fine pointers (Street.tsx),
    // and a centred or absent pointer gives exactly zero. It settles to zero while inspecting.
    const aimGoal = lookGoal(streetState.pointer, goalLook.current);
    if (inspecting) {
      aimGoal.yaw = 0;
      aimGoal.pitch = 0;
    }
    const lk = turn.current;
    lk.yaw = snap ? 0 : damp(lk.yaw, aimGoal.yaw, LOOK.lambda, dt);
    lk.pitch = snap ? 0 : damp(lk.pitch, aimGoal.pitch, LOOK.lambda, dt);
    if (Math.abs(lk.yaw) < 1e-5) lk.yaw = 0;
    if (Math.abs(lk.pitch) < 1e-5) lk.pitch = 0;
    streetState.look.yaw = lk.yaw;
    streetState.look.pitch = lk.pitch;

    // `q` stays the damped rail target (it is what the next frame damps from); the view aims at a turned copy.
    const from = eye.current;
    const at = aim.current;
    const railP = f.mode === 'out' ? to : null;
    from[0] = railP ? railP[0] : p.x;
    from[1] = railP ? railP[1] : p.y;
    from[2] = railP ? railP[2] : p.z;
    at[0] = f.mode === 'out' ? look[0] : q.x;
    at[1] = f.mode === 'out' ? look[1] : q.y;
    at[2] = f.mode === 'out' ? look[2] : q.z;

    // Hover lean toward the stall under the pointer: rail only, never while flying.
    const hovered = streetState.hovered;
    const lg = goalLean.current;
    if (hovered && f.mode === 'rail' && !snap) leanToward(lg, from, at, FOCUS[hovered], LEAN_MAX);
    else lg.yaw = lg.pitch = 0;
    const ln = lean.current;
    ln.yaw = snap ? 0 : damp(ln.yaw, lg.yaw, LOOK.lambda, dt);
    ln.pitch = snap ? 0 : damp(ln.pitch, lg.pitch, LOOK.lambda, dt);
    if (Math.abs(ln.yaw) < 1e-5) ln.yaw = 0;
    if (Math.abs(ln.pitch) < 1e-5) ln.pitch = 0;

    const aimed = rotateLook(turned.current, from, at, lk.yaw + ln.yaw, lk.pitch + ln.pitch);

    // Where the camera is this frame, and what it looks at.
    const showP = seenNow.position;
    const showAim = seenNow.aim;
    if (f.mode === 'rail') {
      showP.copy(p);
      showAim.set(aimed[0], aimed[1], aimed[2]);
    } else if (f.mode === 'in' || f.mode === 'held') {
      if (f.mode === 'in') {
        f.k = Math.min(f.k + step, 1);
        if (f.k >= 1) {
          f.mode = 'held';
          arrived();
        }
      }
      const e = easeInOut(f.k);
      lerp3(showP, f.fromPosition, f.to.position, e);
      lerp3(showAim, f.fromAim, f.to.target, e);
    } else {
      // Out: toward the live rail pose (scroll is locked, so it holds still), turned like the rail view.
      f.k = Math.min(f.k + step, 1);
      const e = easeInOut(f.k);
      lerp3(showP, f.fromPosition, to, e);
      lerp3(showAim, f.fromAim, aimed, e);
      if (f.k >= 1) {
        f.mode = 'rail';
        f.id = null;
        p.set(to[0], to[1], to[2]);
        q.set(look[0], look[1], look[2]);
      }
    }

    const breath = Math.sin(streetState.time * BREATH.rate) * BREATH.amplitude;
    camera.position.set(showP.x, showP.y + breath, showP.z);
    camera.lookAt(showAim.x, showAim.y + breath * 0.6, showAim.z);
    const seen = streetState.camera;
    seen.x = camera.position.x;
    seen.y = camera.position.y;
    seen.z = camera.position.z;

    if (camera instanceof PerspectiveCamera) {
      const { width, height } = state.size;
      let resized = false;
      if (l.width !== width || l.height !== height) {
        const frame = framing(width, height);
        l.width = width;
        l.height = height;
        l.fov = frame.fov;
        l.frameY = frame.shiftY;
        l.wide = frame.wide;
        resized = true;
      }
      // Inspecting centres the lens on the screen; the rail shifts it away from the card.
      const goalX = inspecting ? 0 : shiftXAt(t, l.wide);
      const goalY = inspecting ? 0 : l.frameY;
      l.shiftX = snap ? goalX : damp(l.shiftX, goalX, LAMBDA, dt);
      l.shiftY = snap || (resized && !inspecting) ? goalY : damp(l.shiftY, goalY, LAMBDA, dt);
      if (Math.abs(l.shiftY - goalY) < 1e-5) l.shiftY = goalY;
      // Re-project only when something moved by a visible amount (~0.1 px).
      if (
        resized ||
        Math.abs(l.shiftX - l.appliedX) * width > 0.1 ||
        Math.abs(l.shiftY - l.appliedY) * height > 0.1 ||
        Number.isNaN(l.appliedX)
      ) {
        l.appliedX = l.shiftX;
        l.appliedY = l.shiftY;
        camera.fov = l.fov;
        camera.setViewOffset(width, height, l.shiftX * width, l.shiftY * height, width, height);
        camera.updateProjectionMatrix();
      }
    }
  });

  return null;
}
