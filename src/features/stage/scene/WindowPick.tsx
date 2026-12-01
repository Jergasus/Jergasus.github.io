'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { useFrame, useThree, type RootState } from '@react-three/fiber';
import { Matrix4, Vector3 } from 'three';
import type { CaseSlug } from '@/content/showcase';
import type { Vec3 } from '../director';
import { isSceneTarget, isTap, pickWindow, WINDOW, type Ray } from '../inspect';
import { openInspect } from '../inspectStore';
import { projectToScreen } from '../projection';
import { stageState } from '../state';
import type { ShopRig } from './shopRig';

/** Per-frame scratch, module scope: there is one stage. */
const SCRATCH = {
  ray: { origin: [0, 0, 0] as Vec3, dir: [0, 0, 0] as Vec3 } satisfies Ray,
  near: new Vector3(),
  far: new Vector3(),
  centre: new Vector3(),
  viewProjection: new Matrix4(),
};

/** The case whose window is under a client point, from the last rendered camera and shop (allocation-free). */
function caseAt({ camera, size }: Pick<RootState, 'camera' | 'size'>, rig: ShopRig, x: number, y: number): CaseSlug | null {
  if (!rig.root.visible) return null;
  const s = SCRATCH;
  const nx = (x / size.width) * 2 - 1;
  const ny = -(y / size.height) * 2 + 1;
  s.near.set(nx, ny, -1).unproject(camera);
  s.far.set(nx, ny, 1).unproject(camera).sub(s.near).normalize();
  s.ray.origin[0] = s.near.x;
  s.ray.origin[1] = s.near.y;
  s.ray.origin[2] = s.near.z;
  s.ray.dir[0] = s.far.x;
  s.ray.dir[1] = s.far.y;
  s.ray.dir[2] = s.far.z;
  return pickWindow(s.ray, rig.window.matrixWorld.elements, stageState.frame);
}

/**
 * Pointer picking for the shop window (spec §8.2). The canvas never takes
 * pointer events (the page scrolls over it), so window listeners cast a ray
 * from the camera against the window rectangle (inspect.ts `pickWindow`, with
 * the shop's current world matrix), and only when the event's target is page
 * background (`isSceneTarget`), never a card, a link or a dialog.
 *
 * - Hover (fine pointer only): once per drawn frame while the pointer is known
 *   it sets `stageState.hovered` and the pointer cursor (`html.stage-hover`).
 * - Click or tap, read on `pointerup` (iOS sends no `click` to window for a
 *   tap on page background): a press under 8 px and 300 ms (never a scroll
 *   gesture, which ends in `pointercancel`) on the window while a site plays
 *   there opens that case (inspectStore). The card's "Ver de cerca" button
 *   keeps its own click and keyboard path.
 *
 * In the E2E build it also projects the window's centre into `stageState.windowSpot`.
 */
export function WindowPick({ rig }: { rig: RefObject<ShopRig | null> }) {
  const get = useThree((state) => state.get);
  const pointer = useRef({ x: 0, y: 0, mouse: false, dirty: false, overScene: false, hovered: null as CaseSlug | null });

  useEffect(() => {
    const p = pointer.current;
    const html = document.documentElement;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    let down: { x: number; y: number; at: number } | null = null;

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !fine.matches) return;
      p.x = event.clientX;
      p.y = event.clientY;
      p.mouse = true;
      p.dirty = true;
    };
    const onScroll = () => {
      p.dirty = true;
    };
    const onLeave = () => {
      p.mouse = false;
    };
    const onDown = (event: PointerEvent) => {
      down = event.isPrimary ? { x: event.clientX, y: event.clientY, at: event.timeStamp } : null;
    };
    const onCancel = () => {
      down = null;
    };
    // The tap is read on pointerup, not click: iOS Safari does not dispatch click to window for
    // a tap on a non-interactive element (the page background over the canvas).
    const onUp = (event: PointerEvent) => {
      const press = down;
      down = null;
      const shop = rig.current;
      if (!press || !event.isPrimary || !shop || !stageState.ready || stageState.inspect || event.button !== 0) return;
      if (!isTap({ dx: event.clientX - press.x, dy: event.clientY - press.y, ms: event.timeStamp - press.at })) return;
      if (!isSceneTarget(event.target as Element | null)) return;
      const id = caseAt(get(), shop, event.clientX, event.clientY);
      if (id) openInspect(id, null);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onCancel, { passive: true });
    html.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      html.removeEventListener('pointerleave', onLeave);
      html.classList.remove('stage-hover');
      stageState.hovered = null;
    };
  }, [get, rig]);

  // After the shop has been posed (priority -1) and before the frame renders.
  useFrame((state) => {
    const shop = rig.current;
    if (!shop) return;
    const p = pointer.current;
    const e2e = process.env.NEXT_PUBLIC_E2E === '1';
    // The camera and the shop were moved this frame: their matrices, before a hover ray or the
    // E2E projection. Nothing else needs them early (a tap uses the last rendered matrices).
    if (p.mouse || e2e) {
      state.camera.updateMatrixWorld();
      shop.root.updateMatrixWorld();
    }
    // Hover: only over page background, never while inspecting.
    let hovered: CaseSlug | null = null;
    if (p.mouse && stageState.ready && !stageState.inspect) {
      if (p.dirty) {
        p.dirty = false;
        p.overScene = isSceneTarget(document.elementFromPoint(p.x, p.y));
      }
      if (p.overScene) hovered = caseAt(state, shop, p.x, p.y);
    }
    if (hovered !== p.hovered) {
      p.hovered = hovered;
      document.documentElement.classList.toggle('stage-hover', hovered !== null);
    }
    stageState.hovered = hovered;

    // E2E only (the tests click the window): NEXT_PUBLIC_E2E is inlined, so the deploy build drops this.
    if (e2e) {
      const { camera, size } = state;
      SCRATCH.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const c = SCRATCH.centre.set(WINDOW.centre[0], WINDOW.centre[1], WINDOW.centre[2]).applyMatrix4(shop.window.matrixWorld);
      const spot = stageState.windowSpot;
      projectToScreen(spot, c.x, c.y, c.z, SCRATCH.viewProjection.elements, size.width, size.height);
      spot.visible &&= shop.root.visible;
    }
  });

  return null;
}
