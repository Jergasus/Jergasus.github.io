import { AddEquation, CustomBlending, DstAlphaFactor, DstColorFactor, MaxEquation, OneFactor, OneMinusDstAlphaFactor, OneMinusDstColorFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, SrcAlphaFactor, SrcColorFactor, Texture, ZeroFactor, type Material } from 'three';
import { describe, expect, it } from 'vitest';
import { inkMaterial, plazaCloudMaterial } from './materials';

/** The fragment shader as compiled with a material's defines: `#ifdef X … #endif` blocks kept only when X is defined. */
function compiled(src: string, defines: Record<string, unknown>): string {
  const out: string[] = [];
  const stack: boolean[] = [];
  for (const line of src.split('\n')) {
    const t = line.trim();
    const on = stack.every(Boolean);
    if (t.startsWith('#ifdef ')) stack.push(t.slice(7).trim() in defines);
    else if (t.startsWith('#ifndef ')) stack.push(!(t.slice(8).trim() in defines));
    else if (t === '#else') stack.push(!stack.pop());
    else if (t === '#endif') stack.pop();
    else if (on) out.push(line);
  }
  return out.join('\n');
}

// Review 5d, I2: a discard in the world's opaque ink program defeats early depth testing on phone GPUs for every
// draw. Only the terrain (the one surface that would cover the far mountains in paper) has it.
describe('the opaque ink programs', () => {
  it('have no discard, unless asked for the hole (the terrain)', () => {
    for (const opts of [{}, { tone: 0.12, stone: true }, { accent: [0.83, 0.25, 0.13] as [number, number, number] }, { glow: [1, 0.6, 0.3] as [number, number, number] }, { lift: true }, { ground: true }, { map: null, sway: true, lift: true }]) {
      const m = inkMaterial(opts);
      expect(compiled(m.fragmentShader, m.defines ?? {}), JSON.stringify(opts)).not.toMatch(/\bdiscard\b/);
    }
    const terrain = inkMaterial({ hole: true });
    expect(compiled(terrain.fragmentShader, terrain.defines ?? {})).toMatch(/\bdiscard\b/);
  });
});

/** What the GPU's fixed-function blend leaves in one channel: the material's factors, the source clamped as written. */
function blended(m: Material, src: number, srcA: number, dst: number, dstA = 1): number {
  const s = Math.min(1, Math.max(0, src)), a = Math.min(1, Math.max(0, srcA));
  const factor = (f: number) => {
    switch (f) {
      case ZeroFactor: return 0;
      case OneFactor: return 1;
      case SrcColorFactor: return s;
      case OneMinusSrcColorFactor: return 1 - s;
      case SrcAlphaFactor: return a;
      case OneMinusSrcAlphaFactor: return 1 - a;
      case DstColorFactor: return dst;
      case OneMinusDstColorFactor: return 1 - dst;
      case DstAlphaFactor: return dstA;
      case OneMinusDstAlphaFactor: return 1 - dstA;
      default: throw new Error(`a blend factor this check does not know: ${f}`);
    }
  };
  expect(m.blending).toBe(CustomBlending);
  const S = s * factor(m.blendSrc), D = dst * factor(m.blendDst);
  switch (m.blendEquation) {
    case AddEquation: return Math.min(1, S + D);
    case MaxEquation: return Math.max(s, dst);
    default: throw new Error(`a blend equation this check does not know: ${m.blendEquation}`);
  }
}

// Review 8, I2 (owner: the clouds over the plaza showed as dark smudges): a plaza cloud only ever lightens what it
// covers. The blend is what guarantees it, whatever colour and alpha the shader writes: swept over every source a
// fragment can write (the GPU clamps it to 0..1) and every background from black to paper and white, never darker.
describe('the plaza\'s clouds', () => {
  it('never make a pixel darker than it was: from black to paper, for anything the shader writes', () => {
    const m = plazaCloudMaterial(new Texture());
    let worst = Infinity;
    for (let dst = 0; dst <= 1 + 1e-9; dst += 1 / 255)
      for (let src = 0; src <= 1 + 1e-9; src += 1 / 32)
        for (let a = 0; a <= 1 + 1e-9; a += 1 / 32) worst = Math.min(worst, blended(m, src, a, dst) - dst);
    expect(worst, 'the most a cloud changes any background (≥ 0: it never darkens)').toBeGreaterThanOrEqual(-1e-12);
  });

  it('lighten the dark things under them (the pond, the roofs) toward paper, and keep what is behind them in its alpha', () => {
    const m = plazaCloudMaterial(new Texture());
    // a dense cloud (paper, its alpha 0.8) over the pond's dark water and a mid-grey roof
    const paper = 0.92;
    for (const dst of [0.08, 0.35, 0.6]) expect(blended(m, paper * 0.8, 0.8, dst)).toBeGreaterThan(dst + 0.5 * (paper - dst));
    expect(m.blendSrcAlpha).toBe(ZeroFactor);
    expect(m.blendDstAlpha).toBe(OneFactor);
  });
});
