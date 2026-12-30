import type { Page } from '@playwright/test';
import { TELA, TIEMPOS } from '../src/features/caida/rafaga';
import { abre, expect, quieta, test } from './fixtures';

/*
 * The gust of wind (owner, 2026-12-30): a video of him over his still picture, only at «Quién soy», every few seconds.
 * Here it runs in real time; its pace is worked out, second by second, in src/features/caida/rafaga.test.ts.
 */
interface Rafaga { hay: boolean; suena: boolean; t: number; cuanto: number }
type W = { __caida: { estado(): { rafaga: Rafaga | null }; ve(id: string): void } };
const rafaga = (page: Page) => page.evaluate(() => (window as unknown as W).__caida.estado().rafaga);
const ve = (page: Page, id: string) => page.evaluate((id) => (window as unknown as W).__caida.ve(id), id);
const enMedio = (page: Page) => page.waitForFunction(() => { const r = (window as unknown as W).__caida.estado().rafaga; return r !== null && r.cuanto === 1 && r.t > 1.2; }, null, { timeout: 15_000 });
const suVideo = (page: Page) => page.evaluate(() => performance.getEntriesByType('resource').filter((r) => /\/rafaga(-movil)?\.mp4$/.test(r.name)).length);

test('it is loaded once, after the title is there, and it does not play there', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => document.body.classList.contains('viva'));
  await expect.poll(async () => (await rafaga(page))?.hay, { timeout: 15_000 }).toBe(true);
  const m = await page.evaluate(() => {
    const r = performance.getEntriesByType('resource') as PerformanceResourceTiming[], suyo = r.find((q) => /\/rafaga(-movil)?\.mp4$/.test(q.name));
    return { pide: suyo?.startTime ?? 0, cargada: (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).loadEventStart, ultima: Math.max(...r.filter((q) => /\/caida\/img\/.*\.(avif|webp)$/.test(q.name)).map((q) => q.responseEnd)) };
  });
  expect(m.pide).toBeGreaterThan(m.cargada);
  expect(m.pide, 'after every picture of the world').toBeGreaterThan(m.ultima);
  await page.waitForTimeout(2500);
  expect(await rafaga(page)).toMatchObject({ suena: false, cuanto: 0 });
  await page.keyboard.press('End');
  await quieta(page, 'contacto');
  await page.waitForTimeout(2500);
  expect(await rafaga(page)).toMatchObject({ suena: false, cuanto: 0 });
  expect(await suVideo(page)).toBe(1);
});

test('at «Quién soy» the first one comes in a second, and the next after a short calm', async ({ page }) => {
  test.setTimeout(60_000);
  await abre(page);
  await expect.poll(async () => (await rafaga(page))?.hay, { timeout: 15_000 }).toBe(true);
  await page.keyboard.press('ArrowDown');
  // the moments the cloth starts and stops, from arriving, as they are painted
  const momentos = await page.evaluate(({ arranca, para }) => new Promise<number[]>((ya) => {
    const m: number[] = [];
    let llego = 0, mueve = false;
    const mira = (ahora: number) => {
      const e = (window as unknown as { __caida: { estado(): { parada: string; viaja: boolean; rafaga: Rafaga } } }).__caida.estado();
      if (!llego && e.parada === 'quien-soy' && !e.viaja) llego = ahora;
      const si = e.rafaga.cuanto > 0 && e.rafaga.t >= arranca && e.rafaga.t < para;
      if (si !== mueve) { m.push((ahora - llego) / 1000); mueve = si; }
      if (m.length === 5) ya(m); else requestAnimationFrame(mira);
    };
    requestAnimationFrame(mira);
  }), TELA);
  console.log(test.info().project.name, 'gusts:', momentos.map((t) => t.toFixed(2)).join('  '));
  const [uno, fin1, dos, fin2, tres] = momentos, [menos, mas] = TIEMPOS.calma, largo = TELA.para - TELA.arranca;
  expect(Math.abs(uno - TIEMPOS.primera)).toBeLessThan(0.5);
  for (const d of [fin1 - uno, fin2 - dos]) expect(Math.abs(d - largo), 'at its own speed').toBeLessThan(0.4);
  for (const c of [dos - fin1, tres - fin2]) { expect(c).toBeGreaterThan(menos - 0.3); expect(c).toBeLessThan(mas + 0.5); }
});

test('leaving in the middle of one, it goes: he is still on the title, and nothing plays out of sight', async ({ page }) => {
  await abre(page, '/#quien-soy');
  await enMedio(page);
  await ve(page, 'titulo');
  await quieta(page, 'titulo');
  expect(await rafaga(page)).toMatchObject({ suena: false, cuanto: 0 });
  await ve(page, 'quien-soy');
  await quieta(page, 'quien-soy');
  await enMedio(page);
  await ve(page, 'sakurai');
  await quieta(page, 'sakurai');
  expect(await rafaga(page)).toMatchObject({ suena: false, cuanto: 0 });
});

test('with the page hidden it waits where it was, and then it goes on', async ({ page }) => {
  await abre(page, '/#quien-soy');
  await enMedio(page);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(300);
  const t = (await rafaga(page))?.t;
  await page.waitForTimeout(500);
  expect((await rafaga(page))?.t).toBe(t);
  await page.evaluate(() => { Reflect.deleteProperty(document, 'hidden'); });
  await expect.poll(async () => (await rafaga(page))?.t).toBeGreaterThan(t as number);
});

test('less motion asked for in one, in the middle or as it begins: he is still at once', async ({ page }) => {
  await abre(page, '/#quien-soy');
  await enMedio(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => rafaga(page), { timeout: 1500 }).toMatchObject({ suena: false, cuanto: 0 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => (window as unknown as W).__caida.estado().rafaga?.suena);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => rafaga(page), { timeout: 1500 }).toMatchObject({ suena: false, cuanto: 0 });
});

test('in low power, or without its video, he is still and everything else is the same', async ({ page, avisos }) => {
  await page.addInitScript(() => { HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('low power', 'NotAllowedError')); });
  await abre(page, '/#quien-soy');
  await expect.poll(() => suVideo(page)).toBe(1);
  await page.waitForTimeout(2500);
  expect(await rafaga(page)).toMatchObject({ hay: false, cuanto: 0 });
  await page.route('**/rafaga*.mp4', (r) => r.abort());
  await page.goto('about:blank');
  await abre(page, '/#quien-soy');
  await page.waitForTimeout(2500);
  expect(await rafaga(page)).toMatchObject({ hay: false, cuanto: 0 });
  await page.keyboard.press('ArrowDown');
  await quieta(page, 'le-tigre-cakes');
  // the video that does not arrive is the one of this test, and nothing else
  expect(avisos.filter((a) => !/Failed to load|failed|aborted|network|access control/i.test(a))).toEqual([]);
  avisos.length = 0;
});
