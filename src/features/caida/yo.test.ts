import { readdirSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

/**
 * Him, on the balcony: one picture (owner, 2026-12-30), and a gust of wind that is a video of that same picture. The
 * engine has it whole (yo-entero), with the front railing apart (reja), because the cloth moves behind the bars; without
 * WebGL it is the same one with the bars already cut out of it (yo). Points of the 640 x 1024 box he is in.
 */
const BARRAS = [[286, 590], [288, 596], [290, 602], [308, 623]] as const;
const SUYOS = [[206, 182], [318, 278], [330, 356], [354, 434], [386, 524], [346, 782]] as const;
/** Where the left edge of the coat was in the picture before this one, as a golden thread: now there is only air. */
const LINEA = [[171, 440], [167, 470], [164, 500]] as const;

async function abre(f: string) {
  const { data, info } = await sharp(`public/caida/img/${f}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const en = ([x, y]: readonly [number, number]) => { const i = (Math.round((y * info.height) / 1024) * info.width + Math.round((x * info.width) / 640)) * 4; return [...data.subarray(i, i + 4)]; };
  return { data, lados: [info.width, info.height], alfas: (p: readonly (readonly [number, number])[]) => p.map((q) => en(q)[3]), en };
}

describe('his picture', () => {
  for (const m of ['', '-movil']) {
    it(`yo${m}.avif: he is whole, and there is nothing of him over the bars`, async () => {
      const { alfas } = await abre(`yo${m}.avif`);
      expect(Math.min(...alfas(SUYOS))).toBeGreaterThan(245);
      expect(Math.max(...alfas(BARRAS))).toBeLessThan(10);
      expect(Math.max(...alfas(LINEA))).toBeLessThan(40);
    });
    it(`yo-entero${m}.avif: the same one, and the cloth goes on behind the bars`, async () => {
      const [cortado, entero, reja] = await Promise.all([abre(`yo${m}.avif`), abre(`yo-entero${m}.avif`), abre(`reja${m}.webp`)]);
      expect(entero.lados).toEqual(cortado.lados);
      expect(reja.lados).toEqual(cortado.lados);
      expect(Math.min(...entero.alfas(BARRAS), ...BARRAS.map((p) => reja.en(p)[0]))).toBeGreaterThan(245);
      expect(Math.max(...entero.alfas(LINEA))).toBeLessThan(40);
      let peor = 0;
      for (let i = 0; i < entero.data.length; i += 4) if (cortado.data[i + 3] > 250 && entero.data[i + 3] > 250) for (let j = 0; j < 3; j++) peor = Math.max(peor, Math.abs(cortado.data[i + j] - entero.data[i + j]));
      expect(peor).toBeLessThan(24);
    });
  }
  it('there is no other drawing of him, and no other video', () => {
    expect(readdirSync('public/caida/img').filter((f) => /^(yo|reja|rafaga|soplo)|\.mp4$/.test(f)).sort()).toEqual(['rafaga-movil.mp4', 'rafaga.mp4', 'reja-movil.webp', 'reja.webp', 'yo-entero-movil.avif', 'yo-entero.avif', 'yo-movil.avif', 'yo.avif']);
  });
});
