'use client';

import { useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, MathUtils, Plane, Ray, Vector2, Vector3 } from 'three';
import { stageState } from '../state';
import { cursorLight } from './bakedMaterial';
import type { ShopRig } from './shopRig';

/*
 * The warm pool of light on the closed shop (spec §7, §8.2; esc-1). With a
 * fine pointer over the page it follows the cursor (damped): the pointer's ray
 * meets the facade plane, clamped to the facade. Otherwise (touch, or before
 * the pointer moves) it drifts slowly over the shutters on its own. It shows
 * while the lights are off and fades as they come on: the hero, and the start
 * of the opening. The term itself is in bakedMaterial.ts.
 */

const COLOR = new Color('#ffc58c');
/** Linear intensity at full strength (the bake's own light is ~1 on a lit wall). */
const INTENSITY = 3.2;
/** Facade extent the pool may move over (shop space, m). */
const BOUNDS = { x: [-2.0, 2.0], y: [0.5, 3.1] } as const;
/** Damping (1/s): brisk after a cursor, lazy while drifting. */
const FOLLOW = 5;
const DRIFT = 1.2;
/** The source sits in front of the pool and above it. */
const SOURCE = new Vector3(0.4, 1.2, 2.8);

export function CursorLight({ rig }: { rig: RefObject<ShopRig | null> }) {
  const state = useRef({
    pool: new Vector2(-0.5, 1.9),
    goal: new Vector2(),
    ndc: new Vector3(),
    ray: new Ray(),
    plane: new Plane(),
    normal: new Vector3(),
    hit: new Vector3(),
    point: new Vector3(),
    snapped: false,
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
    if (!follow) {
      // A slow figure over the window and door shutters (no clock jumps: the stage time pauses with the tab).
      const t = stageState.time;
      s.goal.set(-0.45 + 0.95 * Math.sin(t * 0.21), 1.85 + 0.42 * Math.sin(t * 0.33 + 1.1));
    }
    const dt = Math.min(delta, 1 / 20);
    const rate = follow ? FOLLOW : DRIFT;
    if (!s.snapped || !stageState.ready) {
      s.pool.copy(s.goal);
      s.snapped = true;
    } else {
      s.pool.set(MathUtils.damp(s.pool.x, s.goal.x, rate, dt), MathUtils.damp(s.pool.y, s.goal.y, rate, dt));
    }

    s.point.set(s.pool.x, s.pool.y, shop.facadeZ);
    shop.inner.localToWorld(cursorLight.point.value.copy(s.point));
    s.point.add(SOURCE);
    shop.inner.localToWorld(cursorLight.source.value.copy(s.point));
    cursorLight.radius.value = 2.1 * shop.root.scale.x;
  });

  return null;
}
