'use client';

import { useEffect, useRef } from 'react';
import { useFrame, useThree, type RootState } from '@react-three/fiber';
import { Matrix4, Vector3 } from 'three';
import { stalls, type StallId } from '@/content/stalls';
import { isSceneTarget, isTap, pickStall, rayBox, screenCenter, stallBox } from '../inspect';
import { openInspect } from '../inspectStore';
import type { Vec3 } from '../layout';
import { projectToScreen } from '../projection';
import { streetState } from '../state';

/** One hit box per stall (world space, computed once), and each screen's centre. */
const BOXES = stalls.map((stall) => ({ id: stall.id, box: stallBox(stall.id), screen: screenCenter(stall.id) }));

/** Per-frame scratch, module scope: there is one street. */
const SCRATCH = {
  origin: [0, 0, 0] as Vec3,
  dir: [0, 0, 0] as Vec3,
  near: new Vector3(),
  far: new Vector3(),
  hits: BOXES.map(({ id }) => ({ id, distance: Infinity })),
  viewProjection: new Matrix4(),
};

/** The stall under a client point, from the last rendered camera (allocation-free). */
function hitAt({ camera, size }: Pick<RootState, 'camera' | 'size'>, x: number, y: number): StallId | null {
  const s = SCRATCH;
  const nx = (x / size.width) * 2 - 1;
  const ny = -(y / size.height) * 2 + 1;
  s.near.set(nx, ny, -1).unproject(camera);
  s.far.set(nx, ny, 1).unproject(camera).sub(s.near).normalize();
  s.origin[0] = s.near.x;
  s.origin[1] = s.near.y;
  s.origin[2] = s.near.z;
  s.dir[0] = s.far.x;
  s.dir[1] = s.far.y;
  s.dir[2] = s.far.z;
  for (let i = 0; i < BOXES.length; i++) {
    s.hits[i].distance = rayBox(s.origin, s.dir, BOXES[i].box) ?? Infinity;
  }
  // A miss is Infinity, which pickStall never picks.
  return pickStall(s.hits);
}

/**
 * Pointer picking for the stalls (spec §8.3b). The canvas never takes pointer
 * events (the page scrolls over it), so window listeners raycast a ray from
 * the camera against one box per stall, and only when the event's target is
 * page background (`isSceneTarget`), never a card, a link or a dialog.
 *
 * - Hover (mouse only): once per frame while the pointer is known, it sets
 *   `streetState.hovered` and the pointer cursor (`html.street-hover`). The
 *   page under the pointer is re-checked only after it moved or the page scrolled.
 * - Click or tap: a press under 8 px and 300 ms (never a scroll gesture) on a
 *   stall opens it (inspectStore).
 *
 * In the E2E build it also projects each screen's centre into `streetState.screenSpots`.
 */
export function StallHits() {
  const get = useThree((state) => state.get);
  const pointer = useRef({ x: 0, y: 0, mouse: false, dirty: false, overScene: false, hovered: null as StallId | null });

  useEffect(() => {
    const p = pointer.current;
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
    const onClick = (event: MouseEvent) => {
      const press = down;
      down = null;
      if (!press || !streetState.ready || streetState.inspect || event.button !== 0) return;
      if (!isTap({ dx: event.clientX - press.x, dy: event.clientY - press.y, ms: event.timeStamp - press.at })) return;
      if (!isSceneTarget(event.target as Element | null)) return;
      const id = hitAt(get(), event.clientX, event.clientY);
      if (id) openInspect(id, null);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('click', onClick);
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('click', onClick);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      document.documentElement.classList.remove('street-hover');
    };
  }, [get]);

  useFrame((state) => {
    const { camera, size } = state;
    const p = pointer.current;
    // Hover: only over page background, never while inspecting.
    let hovered: StallId | null = null;
    if (p.mouse && streetState.ready && !streetState.inspect) {
      if (p.dirty) {
        p.dirty = false;
        p.overScene = isSceneTarget(document.elementFromPoint(p.x, p.y));
      }
      if (p.overScene) hovered = hitAt(state, p.x, p.y);
    }
    if (hovered !== p.hovered) {
      p.hovered = hovered;
      document.documentElement.classList.toggle('street-hover', hovered !== null);
    }
    streetState.hovered = hovered;

    // E2E only (the tests click the screens): NEXT_PUBLIC_E2E is inlined, so the deploy build drops this.
    if (process.env.NEXT_PUBLIC_E2E === '1') {
      camera.updateMatrixWorld();
      SCRATCH.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      for (const { id, screen } of BOXES) {
        projectToScreen(streetState.screenSpots[id], screen[0], screen[1], screen[2], SCRATCH.viewProjection.elements, size.width, size.height);
      }
    }
  });

  return null;
}
