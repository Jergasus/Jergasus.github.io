import { HUB, hubPanBounds, hubPose, project, type HubSlot, type Pan } from '@/features/film/hub';
import { STALL } from '@/features/film/plaza';
import { layoutFor } from '@/features/film/timeline';

/*
 * Shared by the plaza's specs: the pan that brings a stall into view, as a visitor would pan to it (the
 * front's centre as near the middle of the view as the pan's bounds allow, on the plaza's own axes).
 */
export function panToward(slot: HubSlot, view: { width: number; height: number }, z = 0): Pan {
  const v = { w: view.width, h: view.height };
  const layout = layoutFor(v.w / v.h);
  const b = hubPanBounds(HUB, v);
  const centre: [number, number, number] = [slot.x + Math.sin(slot.rotY) * STALL.front, 1.6, slot.z + Math.cos(slot.rotY) * STALL.front];
  let best = { x: 0, gap: Infinity };
  for (let x = b.x[0]; x <= b.x[1] + 1e-9; x += 0.05) {
    const at = project(hubPose(layout, { x, z }), v, centre);
    const gap = Math.abs(at.x - v.w / 2);
    if (at.depth > 0 && gap < best.gap) best = { x: Math.round(x * 100) / 100, gap };
  }
  return { x: best.x, z };
}
