import type { Page } from '@playwright/test';
import { abre, expect, HOME, LOCALES, pon, quieta, seSale, test } from './fixtures';

/*
 * The four webs on a phone (owner, 2026-12-28): the web rules. The sizes are what Safari leaves with its bars on the
 * screen, and a low phone also without them; and two narrow ones.
 */
const TELEFONOS = [[320, 568], [360, 640], [375, 553], [375, 667], [390, 664], [393, 659], [430, 740]] as const;
const OBRAS = ['le-tigre-cakes', 'sakurai', 'jv-tournaments', 'questday'];

const mide = (page: Page) => page.evaluate(() => {
  const caja = (q: string) => { const r = (document.querySelector(q) as HTMLElement).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, x1: r.right, y1: r.bottom }; };
  const letras = (q: string) => { const g = document.createRange(); g.selectNodeContents(document.querySelector(q) as Element); const r = g.getBoundingClientRect(); return { x: r.x, y: r.y, x1: r.right, y1: r.bottom }; };
  return { marco: caja('.marco'), nombres: caja('.nombres'), h3: letras('.nombres .aqui h3'), linea: letras('.nombres .aqui .linea'), que: letras('.nombres .aqui .que'), ver: caja('.nombres .aqui .ver'), corta: Boolean(document.querySelector('.nombres .aqui .largo')), puntos: getComputedStyle(document.querySelector('.cuenta') as Element).visibility };
});

for (const [width, height] of TELEFONOS) test.describe(`a phone of ${width}x${height}`, () => {
  test.use({ viewport: { width, height } });
  for (const l of LOCALES) test(`${l}: the web takes the screen, and its words are whole under it`, async ({ page }) => {
    await abre(page, HOME[l]);
    for (const o of OBRAS) {
      await pon(page, o);
      const m = await mide(page), donde = `${l} ${o}`;
      expect(m.marco.x, donde).toBe(16);
      expect(width - m.marco.x1, donde).toBe(16);
      expect(m.marco.h, donde).toBeGreaterThan(height * 0.54);
      expect(m.nombres.y, donde).toBeGreaterThan(m.marco.y1);
      // the name and the button, side by side; under them, what it is and whose it is
      expect(m.h3.x1 + 8, donde).toBeLessThan(m.ver.x);
      expect(m.ver.y, donde).toBeGreaterThan(m.nombres.y1);
      expect(m.linea.y, donde).toBeGreaterThanOrEqual(m.ver.y1);
      expect(m.que.y, donde).toBeGreaterThanOrEqual(m.linea.y1 - 1);
      expect(m.que.y1, donde).toBeLessThanOrEqual(height - 8);
      expect(m.corta, `${donde}: nothing to scroll`).toBe(false);
      expect(await seSale(page), donde).toEqual([]);
      expect(m.ver.h).toBeGreaterThanOrEqual(44); expect(m.ver.w).toBeGreaterThanOrEqual(100);
      for (const a of await page.locator('.nombres li > a').all()) { const b = await a.boundingBox(); expect(Math.min(b?.width ?? 0, b?.height ?? 0)).toBeGreaterThan(43.99); /* Firefox: 43.99998 */ }
      expect(m.puntos, `${donde}: the names are there, the dots are not`).toBe('hidden');
    }
  });
  for (const l of LOCALES) test(`${l}: the title stands at the foot, with air, and leaves the tree and him in sight`, async ({ page }) => {
    await abre(page, HOME[l]);
    await pon(page, 'titulo');
    const m = await page.evaluate(() => {
      const r = (q: string) => (document.querySelector(q) as HTMLElement).getBoundingClientRect(), b = r('.terraza');
      return { h1: r('h1'), frase: r('.frase'), nav: r('.titulo nav'), pista: r('.pista'), balcon: b.top + 0.72 * b.height, menu: [...document.querySelectorAll('.titulo nav a')].map((a) => a.getBoundingClientRect().toJSON() as DOMRect) };
    });
    expect(m.h1.top, 'under his balcony').toBeGreaterThan(m.balcon);
    expect(m.frase.top).toBeGreaterThanOrEqual(m.h1.bottom);
    expect(m.nav.top - m.frase.bottom).toBeGreaterThanOrEqual(12);
    expect(m.pista.top - m.nav.bottom).toBeGreaterThanOrEqual(8);
    expect(height - m.pista.bottom, 'nothing empty under it').toBeLessThanOrEqual(20);
    for (const [i, a] of m.menu.entries()) {
      expect(Math.min(a.width, a.height)).toBeGreaterThan(47.99);
      if (i) expect(a.left - m.menu[i - 1].right).toBeGreaterThanOrEqual(8);
    }
    expect(await seSale(page)).toEqual([]);
  });
  test('at the other stops the dots have room: off the edge, and above the words', async ({ page }) => {
    await abre(page);
    for (const p of ['titulo', 'quien-soy', 'contacto']) {
      await pon(page, p);
      await page.waitForTimeout(800); // they go to their place softly
      const m = await page.evaluate((p) => {
        const c = document.querySelector('.cuenta') as HTMLElement, suyas = [...c.querySelectorAll('a')].map((a) => a.getBoundingClientRect()), i = (c.querySelector('i') as HTMLElement).getBoundingClientRect();
        return { ve: getComputedStyle(c).visibility, x: i.x, arriba: suyas[0].top, abajo: suyas[suyas.length - 1].bottom, alto: Math.min(...suyas.map((r) => r.height)), letras: (document.querySelector(`[data-parada="${p}"] :is(h1, h2)`) as HTMLElement).getBoundingClientRect().top, idiomas: p === 'titulo' ? (document.querySelector('.idiomas') as HTMLElement).getBoundingClientRect().bottom : 0 };
      }, p);
      expect(m.ve, p).toBe('visible');
      expect(m.x, p).toBeGreaterThanOrEqual(20);
      expect(m.arriba, p).toBeGreaterThanOrEqual(m.idiomas);
      expect(m.abajo, p).toBeLessThanOrEqual(m.letras);
      expect(m.alto, p).toBeGreaterThanOrEqual(24);
    }
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 393, height: 659 } });
  test('the pictures and the films are the ones made for it', async ({ page }) => {
    await abre(page, '/#sakurai');
    await quieta(page, 'sakurai');
    await expect.poll(() => page.evaluate(() => performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname).filter((q) => q.includes('/webs/')).map((q) => (/-(\w+)\.\w+$/.exec(q) as RegExpExecArray)[1]).filter((q, i, t) => t.indexOf(q) === i))).toEqual(['telefono']);
  });
});
