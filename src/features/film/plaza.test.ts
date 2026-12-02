import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { projects } from '@/content/projects';
import { HUB, hubPose } from './hub';
import { BAKED_HANDOFF, FWD, HANDOFF, PLAZA_PLACES, POND, RIGHT, handoffFromPose, sameHandoff, setHandoff, type HandoffCamera } from './plaza';
import { envFiles, initialFiles } from './plazaFiles';
import { POSTER, parseManifest } from './sequence';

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

/** The camera's quaternion looking from `position` at `target`, up +y (three's lookAt for a camera). */
const lookQuaternion = (position: readonly number[], target: readonly number[]) => {
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(...position), new Vector3(...target), new Vector3(0, 1, 0)));
  return [q.x, q.y, q.z, q.w] as const;
};
const baked = (layout: (typeof LAYOUTS)[number]): HandoffCamera => {
  const L = plaza.layouts[layout];
  return { size: L.size, fov: L.fov, position: L.position, target: L.target };
};

describe('the hand-off camera from the manifest (its single source of truth)', () => {
  it.each(LAYOUTS)('a pose (position, quaternion, fov) gives back the %s camera it was made from', (layout) => {
    const L = baked(layout);
    const cam = handoffFromPose({ position: L.position, quaternion: lookQuaternion(L.position, L.target), fov: L.fov }, L.size);
    expect(sameHandoff(cam, L)).toBe(true);
    expect(cam.size).toEqual(L.size);
  });

  it('tells a moved camera from the baked one: 2 cm, a 0.2° turn, another fov or aspect', () => {
    const L = baked('mobile');
    const q = lookQuaternion(L.position, L.target);
    const turned = new Quaternion(...q).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.0035));
    expect(sameHandoff(handoffFromPose({ position: [L.position[0] + 0.02, L.position[1], L.position[2]], quaternion: q, fov: L.fov }, L.size), L)).toBe(false);
    expect(sameHandoff(handoffFromPose({ position: L.position, quaternion: [turned.x, turned.y, turned.z, turned.w], fov: L.fov }, L.size), L)).toBe(false);
    expect(sameHandoff(handoffFromPose({ position: L.position, quaternion: q, fov: L.fov + 0.5 }, L.size), L)).toBe(false);
    expect(sameHandoff(handoffFromPose({ position: L.position, quaternion: q, fov: L.fov }, [L.size[0], L.size[1] * 1.1]), L)).toBe(false);
  });

  it('setHandoff puts the manifest\'s camera on the plaza (hubPose) and says whether it is the baked one', () => {
    const keep = structuredClone(HANDOFF.desktop);
    try {
      const L = baked('desktop');
      const moved = handoffFromPose({ position: [L.position[0], L.position[1] + 1, L.position[2]], quaternion: lookQuaternion(L.position, L.target), fov: L.fov }, L.size);
      expect(setHandoff('desktop', moved)).toBe(false);
      expect(hubPose('desktop', { x: 0, z: 0 }).position[1]).toBeCloseTo(L.position[1] + 1, 9);
      expect(setHandoff('desktop', L)).toBe(true);
      expect(sameHandoff(HANDOFF.desktop, BAKED_HANDOFF.desktop)).toBe(true);
    } finally {
      Object.assign(HANDOFF.desktop, keep);
    }
  });
});

describe('the journey\'s manifest hands over to the real-time plaza\'s camera', () => {
  const file = resolve(PUBLIC, 'journey/manifest.json');
  // The frames are generated (placeholders: scripts/journey-placeholder.ts) or committed (the art task's):
  // a checkout without them must say so, never pass quietly. ALLOW_NO_JOURNEY=1 for a bare checkout.
  it('is there (generate the placeholders, or commit the real frames)', () => {
    expect(existsSync(file) || process.env.ALLOW_NO_JOURNEY === '1', file).toBe(true);
  });

  it.runIf(existsSync(file))('handoff[format] is the camera the plaza was baked for (camera.json): position, orientation (zero roll), fov, the frames\' aspect', () => {
    const m = parseManifest(JSON.parse(readFileSync(file, 'utf8')));
    for (const [format, layout] of [['phone', 'mobile'], ['desktop', 'desktop']] as const) {
      const cam = handoffFromPose(m.handoff[format], [m[format].width, m[format].height]);
      expect(sameHandoff(cam, baked(layout)), format).toBe(true);
      // The page's poster is the manifest's.
      expect(m[format].poster, format).toBe(POSTER[format]);
    }
  });
});

describe('the plaza\'s files (scripts/plaza-assets.mjs)', () => {
  /** A file's bytes as GitHub Pages serves them: gzipped (it gzips .glb, .wasm, .bin and .json; the report has the evidence). */
  const wire = (f: string) => gzipSync(readFileSync(resolve(PUBLIC, 'plaza', f)), { level: 6 }).length;

  it.each(LAYOUTS)('every file the %s plaza loads is shipped', (layout) => {
    for (const f of [...initialFiles(layout), ...envFiles(layout, env)]) expect(existsSync(resolve(PUBLIC, 'plaza', f)), f).toBe(true);
  });

  it('the phone\'s first load (what the hand-off frame needs, the Basis transcoder included) is within 1.5 MB on the wire', () => {
    const files = [...initialFiles('mobile'), 'basis/basis_transcoder.js', 'basis/basis_transcoder.wasm'];
    const total = files.reduce((sum, f) => sum + Math.min(wire(f), readFileSync(resolve(PUBLIC, 'plaza', f)).length), 0);
    expect(total).toBeLessThanOrEqual(1_500_000);
  });

  // KTX2Loader's zstd decoder is aliased to a stub (next.config.ts): every shipped KTX2 must be Basis ETC1S.
  it('every KTX2 is Basis ETC1S (BasisLZ supercompression), never zstd', () => {
    const files = readdirSync(resolve(PUBLIC, 'plaza')).filter((f) => f.endsWith('.ktx2'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const b = readFileSync(resolve(PUBLIC, 'plaza', f));
      // The KTX2 header: the identifier, then vkFormat … supercompressionScheme (uint32 at byte 44): 1 = BasisLZ, 2 = zstd.
      expect(b.subarray(1, 7).toString('latin1'), f).toBe('KTX 20');
      expect(b.readUInt32LE(44), f).toBe(1);
    }
  });

  it('the Basis transcoder is self-hosted and matches the bundled three (its KTX2Loader)', () => {
    for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
      const shipped = readFileSync(resolve(PUBLIC, 'plaza/basis', f));
      const bundled = readFileSync(resolve(process.cwd(), 'node_modules/three/examples/jsm/libs/basis', f));
      expect(shipped.equals(bundled), f).toBe(true);
    }
  });
});
