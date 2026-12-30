import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addressOf, allWebs, listed, webs } from './webs';

describe('the webs', () => {
  it('a business that did not ask for its web says so; his own products need nobody’s word', () => {
    for (const w of allWebs) expect(w.permission === 'not-needed', w.id).toBe(w.relation === 'own');
    expect(allWebs.filter((w) => w.relation === 'proposal').map((w) => w.id)).toEqual(['le-tigre-cakes']);
  });
  it('withdrawing one is its permission alone: the rest stay, in their order', () => {
    const sin = listed(allWebs.map((w) => (w.id === 'le-tigre-cakes' ? { ...w, permission: 'withdrawn' as const } : w)));
    expect(sin.map((w) => w.id)).toEqual(['sakurai', 'jv-tournaments', 'questday']);
  });
  it('SakurAI opens in Spanish from the page in Spanish', () => {
    const s = allWebs.find((w) => w.id === 'sakurai')!;
    expect([addressOf(s, 'es'), addressOf(s, 'ca'), addressOf(s, 'en')]).toEqual(['https://www.getsakurai.com/es/', 'https://www.getsakurai.com', 'https://www.getsakurai.com']);
  });
  it('each one has its picture and its video, for wide screens and for phones, inside the project', () => {
    for (const w of webs) for (const f of ['ancho.avif', 'ancho.mp4', 'movil.avif', 'movil.mp4']) {
      const file = join(process.cwd(), 'public/caida/webs', `${w.id}-${f}`);
      expect(existsSync(file), file).toBe(true);
      expect(statSync(file).size, file).toBeLessThan(f.endsWith('avif') ? 110e3 : 3e6);
    }
  });
});
