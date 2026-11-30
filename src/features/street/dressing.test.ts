import { describe, expect, it } from 'vitest';
import { stalls } from '@/content/stalls';
import { CAMERA_STOPS, STREET, stallPlacement } from './layout';
import {
  LANTERN_DROP,
  SHRINE_Z,
  TORII_Z,
  WIRE,
  backgroundStalls,
  catenaryY,
  createLightPool,
  poolLights,
  wireLanterns,
  wireZs,
} from './dressing';

const lastStallZ = Math.min(...stalls.map((s) => stallPlacement(s.id).position[2]));
const shrineStop = CAMERA_STOPS[CAMERA_STOPS.length - 1];

describe('torii and shrine', () => {
  it('stand past the last stall, the torii first, both ahead of the shrine stop', () => {
    expect(TORII_Z).toBeLessThan(lastStallZ - 4);
    expect(SHRINE_Z).toBeLessThan(TORII_Z - 4);
    expect(TORII_Z).toBeLessThan(shrineStop.position[2] - 5);
  });

  it('keeps the whole torii in a 50° view from the shrine stop', () => {
    const distance = shrineStop.position[2] - TORII_Z;
    const top = (5.1 - STREET.eyeHeight) / distance;
    expect(Math.atan(top)).toBeLessThan((25 * Math.PI) / 180);
  });
});

describe('lantern wires', () => {
  it('cross the street every ~5 m from the entrance to just before the torii', () => {
    const zs = wireZs();
    expect(zs.length).toBeGreaterThanOrEqual(6);
    expect(zs[0]).toBeLessThanOrEqual(0);
    expect(zs[0]).toBeGreaterThan(-4);
    for (let i = 1; i < zs.length; i++) expect(zs[i - 1] - zs[i]).toBeCloseTo(WIRE.spacing, 6);
    expect(zs[zs.length - 1]).toBeGreaterThan(TORII_Z + 2);
  });

  it('sag between the poles: highest at the poles, lowest over the centreline', () => {
    expect(catenaryY(WIRE.poleX)).toBeCloseTo(WIRE.endY, 6);
    expect(catenaryY(-WIRE.poleX)).toBeCloseTo(WIRE.endY, 6);
    expect(catenaryY(0)).toBeCloseTo(WIRE.endY - WIRE.sag, 6);
    expect(catenaryY(1)).toBeLessThan(catenaryY(2));
  });

  it('hang alternating red and white lanterns over the street, well above eye height', () => {
    const lanterns = wireLanterns();
    expect(lanterns.length).toBe(wireZs().length * WIRE.lanternsPerWire);
    for (const l of lanterns) {
      const [x, y, z] = l.position;
      expect(Math.abs(x)).toBeLessThanOrEqual(STREET.halfWidth - 0.3);
      expect(y).toBeCloseTo(catenaryY(x), 6);
      expect(y - LANTERN_DROP).toBeGreaterThan(STREET.eyeHeight + 1.2);
      expect(wireZs()).toContain(z);
    }
    const first = lanterns.filter((l) => l.wire === 0).map((l) => l.red);
    for (let i = 1; i < first.length; i++) expect(first[i]).not.toBe(first[i - 1]);
  });
});

describe('background stalls', () => {
  it.each([4, 10])('places %i silhouettes behind the hero row, facing the street', (count) => {
    const placed = backgroundStalls(count);
    expect(placed).toHaveLength(count);
    for (const { position, rotationY } of placed) {
      // Hero stalls reach 2.1 m back from the street edge.
      expect(Math.abs(position[0])).toBeGreaterThan(STREET.halfWidth + 3);
      expect(rotationY).toBe(position[0] < 0 ? 0 : Math.PI);
      expect(position[2]).toBeLessThan(0);
      expect(position[2]).toBeGreaterThan(TORII_Z);
    }
    expect(placed.some((p) => p.position[0] < 0)).toBe(true);
    expect(placed.some((p) => p.position[0] > 0)).toBe(true);
    expect(backgroundStalls(count)).toEqual(placed);
  });

  it('spreads the lite set along the whole street, not bunched at the entrance', () => {
    const zs = backgroundStalls(4).map((p) => p.position[2]);
    expect(Math.min(...zs)).toBeLessThan(lastStallZ + 6);
  });
});

describe('poolLights', () => {
  const sources = [0, -4.6, -9.2, -13.8, -18.4, -23, -27.6, -34];

  it('lights the nearest sources and never more than the slots', () => {
    const pool = poolLights(sources.map((z) => Math.abs(z + 5)), 3, 3, 10);
    expect(pool).toHaveLength(3);
    expect(pool.map((p) => p.index).sort()).toEqual([0, 1, 2]);
    for (const p of pool) expect(p.intensity).toBeGreaterThanOrEqual(0);
  });

  it('never pops: each source fades continuously as the camera walks', () => {
    let previous: number[] | null = null;
    for (let cam = 2; cam > -40; cam -= 0.02) {
      const pool = poolLights(sources.map((z) => Math.abs(z - cam)), 3, 3, 10);
      const level = sources.map((_, i) => pool.find((p) => p.index === i)?.intensity ?? 0);
      if (previous) {
        for (let i = 0; i < sources.length; i++) expect(Math.abs(level[i] - previous[i])).toBeLessThan(0.05);
      }
      previous = level;
    }
  });

  it('keeps the closest source near full strength', () => {
    const pool = poolLights(sources.map((z) => Math.abs(z + 4.6)), 3, 3, 10);
    expect(Math.max(...pool.map((p) => p.intensity))).toBeGreaterThan(0.7);
  });
});

describe('createLightPool', () => {
  const sources = [0, -4.6, -9.2, -13.8, -18.4, -23, -27.6, -34];

  it('matches poolLights and reuses its own arrays on every update', () => {
    const pool = createLightPool(sources.length, 3);
    const first = pool.update(sources.map((z) => Math.abs(z + 5)), 3, 10);
    for (let cam = 2; cam > -40; cam -= 0.7) {
      const distances = sources.map((z) => Math.abs(z - cam));
      const slots = pool.update(distances, 3, 10);
      expect(slots).toBe(first);
      const expected = poolLights(distances, 3, 3, 10);
      const byIndex = (list: readonly { index: number; intensity: number }[]) =>
        Object.fromEntries(list.filter((s) => s.intensity > 0).map((s) => [s.index, s.intensity.toFixed(6)]));
      expect(byIndex(slots)).toEqual(byIndex(expected));
    }
  });
});
