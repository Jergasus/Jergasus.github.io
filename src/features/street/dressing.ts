import { stalls } from '@/content/stalls';
import { CAMERA_STOPS, STREET, stallPlacement, type Vec3 } from './layout';

/*
 * Street dressing: where the pieces that are not stalls go (wires, lanterns,
 * background stalls, the torii and the shrine). Pure, in metres, on the same
 * axes as layout.ts (+x right, +y up, the street runs down -z).
 */

const SHRINE_STOP_Z = CAMERA_STOPS[CAMERA_STOPS.length - 1].position[2];

/** The torii stands 8 m ahead of the shrine stop, so its whole 5 m frame fits a 50° view. */
export const TORII_Z = SHRINE_STOP_Z - 8;
/** The shrine sits behind the torii, framed by its pillars. */
export const SHRINE_Z = SHRINE_STOP_Z - 14;

/** A kit lantern hangs this far below its hook (the `lantern` node's origin). */
export const LANTERN_DROP = 0.45;

/** Lantern wires across the street, strung between poles behind the stall rows. */
export const WIRE = {
  spacing: 5,
  firstZ: -2,
  /** Poles stand just behind the hero stalls (whose backs reach |x| = 5.1). */
  poleX: 5.4,
  endY: 4.35,
  sag: 0.8,
  lanternsPerWire: 7,
  /** Lanterns hang over the street only: |x| <= span. */
  span: 2.6,
} as const;

const LAST_STALL_Z = Math.min(...stalls.map((s) => stallPlacement(s.id).position[2]));

/** z of every wire, from the entrance to just before the torii. */
export function wireZs(): number[] {
  const zs: number[] = [];
  for (let z = WIRE.firstZ; z > TORII_Z + 4; z -= WIRE.spacing) zs.push(z);
  return zs;
}

/** Height of a wire at `x` (a parabola: close enough to a catenary at this sag). */
export function catenaryY(x: number): number {
  const u = x / WIRE.poleX;
  return WIRE.endY - WIRE.sag * (1 - u * u);
}

export interface WireLantern {
  /** The hook point on the wire; the lantern hangs `LANTERN_DROP` below it. */
  position: Vec3;
  red: boolean;
  wire: number;
}

/** Lanterns along every wire, alternating red and white (and offset wire to wire). */
export function wireLanterns(): WireLantern[] {
  const out: WireLantern[] = [];
  const n = WIRE.lanternsPerWire;
  wireZs().forEach((z, wire) => {
    for (let k = 0; k < n; k++) {
      const x = -WIRE.span + (k * 2 * WIRE.span) / (n - 1);
      out.push({ position: [x, catenaryY(x), z], red: (k + wire) % 2 === 0, wire });
    }
  });
  return out;
}

/**
 * Background stall silhouettes, a second row behind the hero stalls, sides
 * alternating and spread evenly from the entrance to the last stall. The kit
 * faces +X, so the left row keeps rotation 0 and the right row turns by π.
 */
export function backgroundStalls(count: number): { position: Vec3; rotationY: number }[] {
  const from = -3;
  const to = LAST_STALL_Z - 4;
  return Array.from({ length: count }, (_, i) => {
    const left = i % 2 === 0;
    const x = STREET.halfWidth + 4.2 + (i % 3) * 0.45;
    const z = from + ((i + 0.5) / count) * (to - from);
    return { position: [left ? -x : x, 0, z] as Vec3, rotationY: left ? 0 : Math.PI };
  });
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * A fixed pool of `slots` point lights shared by many lantern sources. Each
 * source weighs `1 - smoothstep(near, far, distance)`; the strongest `slots`
 * get a light at `weight - cutoff`, where `cutoff` is the next weight down.
 * Two sources swapping places in the ranking have equal weights, so the one
 * leaving and the one arriving are both at 0 then: lights never pop.
 */
export function poolLights(
  distances: readonly number[],
  slots: number,
  near: number,
  far: number,
): { index: number; intensity: number }[] {
  return createLightPool(distances.length, slots)
    .update(distances, near, far)
    .filter((slot) => slot.index >= 0)
    .map((slot) => ({ ...slot }));
}

export interface LightSlot {
  /** The source this light sits on, or -1 when there are fewer sources than slots. */
  index: number;
  intensity: number;
}

/**
 * `poolLights` for the frame loop: every array and slot object is allocated
 * once here, and `update` rewrites and returns the same `slots` array.
 */
export function createLightPool(count: number, slots: number) {
  const weights = new Float64Array(count);
  const taken = new Uint8Array(count);
  const out: LightSlot[] = Array.from({ length: slots }, () => ({ index: -1, intensity: 0 }));
  const strongest = () => {
    let best = -1;
    for (let i = 0; i < count; i++) if (!taken[i] && (best < 0 || weights[i] > weights[best])) best = i;
    return best;
  };
  return {
    slots: out as readonly LightSlot[],
    update(distances: readonly number[], near: number, far: number): readonly LightSlot[] {
      for (let i = 0; i < count; i++) {
        weights[i] = 1 - smoothstep(near, far, distances[i]);
        taken[i] = 0;
      }
      for (let k = 0; k < slots; k++) {
        const index = strongest();
        out[k].index = index;
        if (index >= 0) taken[index] = 1;
      }
      const next = strongest();
      const cutoff = next >= 0 ? weights[next] : 0;
      for (let k = 0; k < slots; k++) {
        const index = out[k].index;
        out[k].intensity = index >= 0 ? Math.max(0, weights[index] - cutoff) : 0;
      }
      return out;
    },
  };
}
