'use client';

import { useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, MathUtils, Plane, Ray, Vector2, Vector3 } from 'three';
import { stageState } from '../state';
import { cursorLight } from './bakedMaterial';
import { keepRendering } from './frames';
import type { ShopRig } from './shopRig';

/*
 * The warm pool of light on the closed shop (spec §7, §8.2; esc-1), the light
 * that makes the night hero. With a fine pointer over the page it follows the
 * cursor (damped): the pointer's ray meets the facade plane, clamped to the
 * facade. Without one (first paint, a pointer that left) it rests on the
 * facade centre-left, as in esc-1; on touch it drifts gently around there. It
 * shows while the lights are off and fades fast as they come on: the hero,
 * and the start of the opening. The term itself is in bakedMaterial.ts.
 */

/** A warm tan, like the lamp in esc-1. */
const COLOR = new Color('#ffc58f');
/** Linear intensity at full strength (the bake's own light is ~1 on a lit wall). */
const INTENSITY = 4.6;
/** Radius of the pool on the facade (m, at scale 1): broad, so it reads on a phone. */
const RADIUS = 2.7;
/** Facade extent the pool may move over (shop space, m). */
const BOUNDS = { x: [-2.0, 2.0], y: [0.5, 3.1] } as const;
/** Where it rests without a pointer: over the awning and the window shutter (esc-1). */
const REST = new Vector2(-0.5, 1.8);
/** Touch drift around the rest point (m) and its speed. */
const DRIFT = { x: 0.35, y: 0.22, rate: 1 } as const;
/** Damping (1/s): brisk after a cursor, lazy otherwise. */
const FOLLOW = 5;
const LAZY = 1.2;
/** The source sits in front of the pool and above it. */
const SOURCE = new Vector3(0.3, 1.3, 3.2);
const FINE = '(hover: hover) and (pointer: fine)';

export function CursorLight({ rig }: { rig: RefObject<ShopRig | null> }) {
  const state = useRef({
    pool: REST.clone(),
    goal: new Vector2(),
    ndc: new Vector3(),
    ray: new Ray(),
    plane: new Plane(),
    normal: new Vector3(),
    hit: new Vector3(),
    point: new Vector3(),
    fine: null as MediaQueryList | null,
  });

  useFrame(({ camera }, delta) => {
    const s = state.current;
    const shop = rig.current;
    const f = stageState.frame;
    if (!shop) return;
    const strength = shop.root.visible ? (1 - f.lights) ** 2.5 : 0;
    cursorLight.color.value.copy(COLOR).multiplyScalar(strength * INTENSITY);
    if (strength < 0.002) return;

    shop.inner.updateWorldMatrix(true, false);
    const pointer = stageState.pointer;
    let follow = false;
    if (pointer.active) {
      // The pointer's ray onto the facade plane (world), back into shop space.
      s.ndc.set(pointer.x, -pointer.y, 0.5).unproject(camera);
      s.ray.origin.copy(camera.position);
      s.ray.direction.copy(s.ndc).sub(camera.position).normalize();
      s.point.set(0, 0, shop.facadeZ);
      shop.inner.localToWorld(s.point);
      s.normal.set(0, 0, 1).transformDirection(shop.inner.matrixWorld);
      s.plane.setFromNormalAndCoplanarPoint(s.normal, s.point);
      if (s.ray.intersectPlane(s.plane, s.hit)) {
        shop.inner.worldToLocal(s.hit);
        s.goal.set(
          MathUtils.clamp(s.hit.x, BOUNDS.x[0], BOUNDS.x[1]),
          MathUtils.clamp(s.hit.y, BOUNDS.y[0], BOUNDS.y[1]),
        );
        follow = true;
      }
    }
    s.fine ??= window.matchMedia(FINE);
    const drifting = !follow && !s.fine.matches;
    if (drifting) {
      // A slow figure around the rest point (the stage clock pauses with the tab: no jumps).
      const t = stageState.time * DRIFT.rate;
      s.goal.set(REST.x + DRIFT.x * Math.sin(t * 0.21), REST.y + DRIFT.y * Math.sin(t * 0.33 + 1.1));
    } else if (!follow) s.goal.copy(REST);

    if (!stageState.ready) s.pool.copy(s.goal);
    else {
      const dt = Math.min(delta, 1 / 20);
      const rate = follow ? FOLLOW : LAZY;
      s.pool.set(MathUtils.damp(s.pool.x, s.goal.x, rate, dt), MathUtils.damp(s.pool.y, s.goal.y, rate, dt));
      if (s.pool.distanceToSquared(s.goal) < 1e-6) s.pool.copy(s.goal);
      if (drifting || !s.pool.equals(s.goal)) keepRendering();
    }

    s.point.set(s.pool.x, s.pool.y, shop.facadeZ);
    shop.inner.localToWorld(cursorLight.point.value.copy(s.point));
    s.point.add(SOURCE);
    shop.inner.localToWorld(cursorLight.source.value.copy(s.point));
    cursorLight.radius.value = RADIUS * shop.root.scale.x;
  });

  return null;
}
