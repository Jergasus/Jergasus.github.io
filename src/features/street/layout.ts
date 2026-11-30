import { stalls, STOP_ORDER, type StallId, type StopId } from '@/content/stalls';

/** Plain tuple vector, three.js axes: +x right, +y up, the street runs down -z. */
export type Vec3 = [number, number, number];

/** Street dimensions in metres. The only source of positions for the scene. */
export const STREET = { halfWidth: 3, stallDepth: 3.2, gap: 1.4, startZ: -6, eyeHeight: 1.6 } as const;

const STALL_STEP = STREET.stallDepth + STREET.gap;
const COUNTER_HEIGHT = 1.2;
/** Stall stop distance so the view is 30° off the street axis: atan(halfWidth / d) = 30°. */
const STALL_STOP_DISTANCE = STREET.halfWidth / Math.tan(Math.PI / 6);
const SHRINE_Z = STREET.startZ - stalls.length * STALL_STEP - 3;

/**
 * Where a stall stands: `position` is the centre of its street-facing front at
 * floor level; `rotationY` turns the kit (which faces +X) to face the centreline.
 */
export function stallPlacement(id: StallId): { position: Vec3; rotationY: number } {
  const i = stalls.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`Unknown stall: ${id}`);
  const left = stalls[i].side === 'left';
  return {
    position: [left ? -STREET.halfWidth : STREET.halfWidth, 0, STREET.startZ - i * STALL_STEP],
    rotationY: left ? 0 : Math.PI,
  };
}

export interface CameraStop {
  id: StopId;
  position: Vec3;
  target: Vec3;
}

function stopFor(id: StopId): CameraStop {
  const y = STREET.eyeHeight;
  if (id === 'entrance') return { id, position: [0, y, 0], target: [0, y, -10] };
  if (id === 'shrine') return { id, position: [0, y, SHRINE_Z + 5], target: [0, y + 0.6, SHRINE_Z - 5] };
  const { position } = stallPlacement(id);
  return {
    id,
    position: [0, y, position[2] + STALL_STOP_DISTANCE],
    target: [position[0], COUNTER_HEIGHT, position[2]],
  };
}

/** One camera stop per `STOP_ORDER` entry, on the street centreline. */
export const CAMERA_STOPS: readonly CameraStop[] = STOP_ORDER.map(stopFor);
