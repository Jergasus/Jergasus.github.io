import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { projects } from '@/content/projects';
import { HUB } from './hub';
import { FWD, HANDOFF, PLAZA_PLACES, POND, RIGHT } from './plaza';
import { envFiles, initialFiles } from './plazaFiles';
import { parseManifest } from './sequence';

/*
 * The plaza's numbers (plaza.ts) are the Blender scene's (camera.json, shipped as public/film/plaza/plaza.json):
 * the hub's mechanics, the page and the real-time venue must agree, and the journey's last frame must be the
 * real-time plaza's camera (the frame contract's `handoff`).
 */
const PUBLIC = resolve(process.cwd(), 'public/film');
const plaza = JSON.parse(readFileSync(resolve(PUBLIC, 'plaza/plaza.json'), 'utf8'));
const env = JSON.parse(readFileSync(resolve(PUBLIC, 'plaza/env.json'), 'utf8'));
const LAYOUTS = ['mobile', 'desktop'] as const;
const close = (a: readonly number[], b: readonly number[], digits = 4) => a.forEach((v, i) => expect(v, `[${i}]`).toBeCloseTo(b[i], digits));

describe('plaza.ts is the Blender plaza (camera.json)', () => {
  it('the plaza\'s axes', () => {
    close(RIGHT, plaza.env.right, 9);
    close(FWD, plaza.env.fwd, 9);
  });

  it('every place of both wings, in the script\'s order, and who stands there', () => {
    expect(PLAZA_PLACES).toHaveLength(plaza.slots.length);
    PLAZA_PLACES.forEach((p, i) => {
      const s = plaza.slots[i];
      expect(p.wing).toBe(s.wing);
      expect(p.k).toBe(s.k);
      close(p.position, s.position, 4);
      expect(p.yaw).toBeCloseTo(s.yaw, 3);
    });
    // The app fills the places as the script does: the same project on the same place.
    for (const s of plaza.slots) {
      const slot = HUB.find((h) => h.slug === s.slug && Math.abs(h.x - s.position[0]) < 1e-3);
      if (s.slug) expect(slot, s.slug).toBeDefined();
      else expect(HUB.some((h) => h.kind === 'spare' && Math.abs(h.x - s.position[0]) < 1e-3)).toBe(true);
    }
    expect(plaza.slots.filter((s: { slug: string | null }) => s.slug).length).toBe(projects.length);
  });

  it('the pond', () => {
    close(POND.centre, plaza.pond.centre, 6);
    expect(POND.ra).toBe(plaza.pond.ra);
    expect(POND.rb).toBe(plaza.pond.rb);
  });

  it.each(LAYOUTS)('the %s hand-off camera', (layout) => {
    const L = plaza.layouts[layout];
    expect(HANDOFF[layout].size).toEqual(L.size);
    expect(HANDOFF[layout].fov).toBeCloseTo(L.fov, 4);
    close(HANDOFF[layout].position, L.position, 4);
    close(HANDOFF[layout].target, L.target, 4);
  });
});

describe('the journey\'s manifest hands over to the real-time plaza\'s camera', () => {
  const file = resolve(PUBLIC, 'journey/manifest.json');
  it.skipIf(!existsSync(file))('handoff[format] is the hand-off camera: position, orientation (zero roll), fov', () => {
    const m = parseManifest(JSON.parse(readFileSync(file, 'utf8')));
    for (const [format, layout] of [['phone', 'mobile'], ['desktop', 'desktop']] as const) {
      const h = m.handoff[format];
      const want = HANDOFF[layout];
      close(h.position, want.position, 3);
      expect(h.fov).toBeCloseTo(want.fov, 2);
      const look = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(...want.position), new Vector3(...want.target), new Vector3(0, 1, 0)));
      const q = new Quaternion(...h.quaternion).normalize();
      // The same orientation (q and -q are the same rotation).
      expect(Math.abs(q.dot(look))).toBeGreaterThan(1 - 1e-6);
      // Its frames have the hand-off frame's aspect.
      expect(m[format].width / m[format].height).toBeCloseTo(want.size[0] / want.size[1], 2);
    }
  });
});

describe('the plaza\'s files (scripts/plaza-assets.mjs)', () => {
  const size = (f: string) => statSync(resolve(PUBLIC, 'plaza', f)).size;

  it.each(LAYOUTS)('every file the %s plaza loads is shipped', (layout) => {
    for (const f of [...initialFiles(layout), ...envFiles(layout, env)]) expect(existsSync(resolve(PUBLIC, 'plaza', f)), f).toBe(true);
  });

  it('the phone\'s first load (what the hand-off frame needs) is within 1.5 MB', () => {
    const total = initialFiles('mobile').reduce((sum, f) => sum + size(f), 0);
    expect(total).toBeLessThanOrEqual(1_572_864);
  });

  it('the Basis transcoder is self-hosted and matches the bundled three (its KTX2Loader)', () => {
    for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
      const shipped = readFileSync(resolve(PUBLIC, 'plaza/basis', f));
      const bundled = readFileSync(resolve(process.cwd(), 'node_modules/three/examples/jsm/libs/basis', f));
      expect(shipped.equals(bundled), f).toBe(true);
    }
  });
});
