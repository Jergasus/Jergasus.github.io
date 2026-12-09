import { AddEquation, CustomBlending, DstAlphaFactor, DstColorFactor, MaxEquation, OneFactor, OneMinusDstAlphaFactor, OneMinusDstColorFactor, OneMinusSrcAlphaFactor, OneMinusSrcColorFactor, SrcAlphaFactor, SrcColorFactor, Texture, ZeroFactor, type Material } from 'three';
import { describe, expect, it } from 'vitest';
import { CLOUD_WASH, inkMaterial, plazaCloudInk, plazaCloudMaterial } from './materials';
import { PAPER } from './textures';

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

// Review 8, I2 and the controller's round 2 (owner: the clouds over the plaza showed as dark smudges; and, the very
// first complaint, "aparecen como manchas blancas"): mist is the paper. A plaza cloud veils what it covers toward the
// scene's paper, never past it: never lighter than paper, never darker over anything darker than paper, and over the
// paper itself only a faint wash (at most CLOUD_WASH darker) so its forms read on open ground.
describe('the plaza\'s clouds', () => {
  const m = plazaCloudMaterial(new Texture());
  /** The paper's channels (textures.ts PAPER) and the washi's brightest tooth over it. */
  const papers = [...PAPER, 0.97];

  it('write what plazaCloudInk says: the paper, the wash capped at CLOUD_WASH, premultiplied by the coverage', () => {
    expect(m.fragmentShader).toContain(`float w = min(wash, ${CLOUD_WASH.toFixed(3)});`);
    expect(m.fragmentShader).toContain('gl_FragColor = vec4(P * (1.0 - w) * a, a);');
    expect(m.fragmentShader).not.toMatch(/\bg\b\s*=|1\.0 \+ g/);
    expect(plazaCloudInk(0.9, 0.5, 1)).toEqual([0.9 * (1 - CLOUD_WASH) * 0.5, 0.5]);
  });

  it('never lighter than paper, never darker over what is darker than paper, at most a faint wash over paper', () => {
    let overPaper = -Infinity, darkening = 0;
    for (const P of papers)
      for (let dst = 0; dst <= P + 1e-9; dst += 1 / 255)
        for (let a = 0; a <= 1 + 1e-9; a += 1 / 32)
          for (const wash of [0, CLOUD_WASH / 2, CLOUD_WASH, 0.2, 1]) {
            const [src, srcA] = plazaCloudInk(P, a, wash);
            const out = blended(m, src, srcA, dst);
            // (1) never lighter than paper
            expect(out, `P ${P} dst ${dst} a ${a} wash ${wash}`).toBeLessThanOrEqual(P + 1e-12);
            // (2) over anything darker than ~90 % of paper it only lightens
            if (dst < 0.9 * P) expect(out).toBeGreaterThanOrEqual(dst - 1e-12);
            // (3) and nowhere more than a 4 % wash darker
            expect(out).toBeGreaterThanOrEqual(dst * 0.96 - 1e-12);
            overPaper = Math.max(overPaper, out - P);
            darkening = Math.max(darkening, (dst - out) / Math.max(dst, 1e-9));
          }
    expect(overPaper).toBeLessThanOrEqual(0);
    expect(darkening).toBeLessThanOrEqual(CLOUD_WASH + 1e-12);
    // (a dense sweep: ~1.7 s alone, longer with every worker busy)
  }, 20_000);

  it('lift the dark things under them (the pond, the roofs) toward paper, and keep what is behind them in its alpha', () => {
    const P = PAPER[1];
    for (const dst of [0.08, 0.35, 0.6]) {
      const [src, srcA] = plazaCloudInk(P, 0.8, CLOUD_WASH);
      expect(blended(m, src, srcA, dst)).toBeGreaterThan(dst + 0.5 * (P - dst));
    }
    expect(m.blendSrcAlpha).toBe(ZeroFactor);
    expect(m.blendDstAlpha).toBe(OneFactor);
  });
});
