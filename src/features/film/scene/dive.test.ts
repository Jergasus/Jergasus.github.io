import { CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, type ShaderMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { createFrame } from '../timeline';
import { BUILD_BG } from './Build';
import { PAPER_BG } from './Paper';
import { PASSAGE_INK, createDive } from './Dive';

// Review 5c, I2: past the glass the build stands on washi; light added there clipped the dive's rings and streaks
// to white. The passage there is ink laid over the paper, so no channel can saturate.
describe('the dive\'s passage on washi', () => {
  const camera = new PerspectiveCamera(40, 1.6, 0.1, 100);
  createDive(camera);
  const overlay = camera.getObjectByName('passage') as Mesh;
  const m = overlay.material as ShaderMaterial;

  it('blends premultiplied: light added where its alpha is 0, ink laid over where it is not', () => {
    expect(m.blending).toBe(CustomBlending);
    expect([m.blendSrc, m.blendDst]).toEqual([OneFactor, OneMinusSrcAlphaFactor]);
  });

  /** One layer laid over the paper at its most (the "over" the shader does), per channel. */
  const over = (dst: number, col: number, k: number) => col * k + dst * (1 - k);

  it('never saturates on the paper, its layers all laid at their most: the rings and streaks stay visible ink', () => {
    const paper = [BUILD_BG.r, BUILD_BG.g, BUILD_BG.b];
    for (const [col, k] of [[PASSAGE_INK.tint, PASSAGE_INK.flash], [PASSAGE_INK.ink, PASSAGE_INK.ring], [PASSAGE_INK.warm, PASSAGE_INK.ring], [PASSAGE_INK.cool, PASSAGE_INK.ring], [PASSAGE_INK.ink, PASSAGE_INK.streak]] as const) {
      expect(k).toBeLessThanOrEqual(1);
      for (let c = 0; c < 3; c++) {
        expect(col[c]).toBeLessThanOrEqual(1);
        expect(over(paper[c], col[c], k)).toBeLessThan(1);
      }
    }
    // the rings and the streaks darken the paper by a good share (they read), the flash only warms it
    const lum = (v: readonly number[]) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    const inked = paper.map((p, c) => over(p, PASSAGE_INK.ink[c], PASSAGE_INK.ring));
    expect(lum(inked) / lum(paper)).toBeLessThan(0.55);
    const warmed = paper.map((p, c) => over(p, PASSAGE_INK.tint[c], PASSAGE_INK.flash));
    expect(Math.max(...warmed)).toBeLessThan(1);
  });

  // Review 5c, round 2: the paper space clears to a near-black sumi wash (PAPER_BG), not washi: light reads there.
  it('lays ink past the fly build\'s glass (washi), adds light before it and in the dark paper space', () => {
    const dive = createDive(camera);
    const frame = createFrame();
    const u = (camera.children.at(-1) as Mesh).material as ShaderMaterial;
    frame.ripple = 0.4;
    for (const [crossed, paper, ink] of [[false, false, 0], [true, false, 1], [false, true, 0]] as const) {
      frame.crossed = crossed;
      frame.paper = paper;
      dive.update(frame, 0, camera, false);
      expect(u.uniforms.uInk.value, `crossed ${crossed}, paper ${paper}`).toBe(ink);
    }
    // the ground behind each: washi past the fly build's glass, the dark sumi wash in the paper space
    expect(BUILD_BG.clone().convertLinearToSRGB().r).toBeGreaterThan(0.85);
    expect(PAPER_BG.clone().convertLinearToSRGB().r).toBeLessThan(0.15);
  });
});
