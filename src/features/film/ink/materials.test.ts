import { describe, expect, it } from 'vitest';
import { inkMaterial } from './materials';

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
