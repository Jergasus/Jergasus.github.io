import { test as base, expect, type Page } from '@playwright/test';

export const LOCALES = ['es', 'ca', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const HOME: Record<Locale, string> = { es: '/', ca: '/ca/', en: '/en/' };
export const PARADAS = ['titulo', 'quien-soy', 'le-tigre-cakes', 'sakurai', 'jv-tournaments', 'questday', 'contacto'];

interface Estado { viva: boolean; parada: string; i: number; viaja: boolean; libre: boolean; entrada: number; calidad: number; petalos: number; videos: string[] }
type W = { __caida: { estado(): Estado; pon(o: { parada?: string; entrada?: number }): void; avanza(dt: number): void } };

/** Every test: nothing breaks in the page, nothing is missing, and nothing leaves the site. */
export const test = base.extend<{ avisos: string[] }>({
  avisos: async ({ page, baseURL }, run) => {
    const avisos: string[] = [];
    page.on('pageerror', (e) => avisos.push(`error: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') avisos.push(`console: ${m.text()}`); });
    page.on('response', (r) => { if (r.status() > 399) avisos.push(`${r.status()}: ${r.url()}`); });
    page.on('request', (r) => { if (/^(https?|wss?):/.test(r.url()) && !r.url().startsWith(baseURL as string)) avisos.push(`outside: ${r.url()}`); });
    await run(avisos);
  },
  page: async ({ page }, run) => { await run(page); },
});
test.afterEach(({ avisos }) => { expect(avisos, 'errors, missing files and requests to other sites').toEqual([]); });

export const estado = (page: Page): Promise<Estado> => page.evaluate(() => (window as unknown as W).__caida.estado());
/** At this stop, and ready for the next gesture. */
export async function quieta(page: Page, parada: string) {
  await expect.poll(async () => { const e = await estado(page); return `${e.parada} ${e.libre ? 'ready' : 'on its way'}`; }, { timeout: 15_000, intervals: [100] }).toBe(`${parada} ready`);
}
/** Opens the page and waits for the world to be there. */
export async function abre(page: Page, url = '/') {
  await page.goto(url);
  await page.waitForFunction(() => ['viva', 'quieta'].some((c) => document.body.classList.contains(c)));
}
/** The pictures of him and the videos the page has asked for. */
export const pedido = (page: Page) => page.evaluate(() => {
  const r = performance.getEntriesByType('resource').map((q) => new URL(q.name).pathname);
  return { suyos: r.filter((q) => /\/img\/(yo|reja)/.test(q)), videos: r.filter((q) => /\.mp4$/.test(q)) };
});
/** Straight to a stop, as when it has been reached. */
export async function pon(page: Page, parada: string) {
  await page.evaluate((parada) => (window as unknown as W).__caida.pon({ parada, entrada: 99 }), parada);
}
/** What sticks out of the screen, of what can be read or pressed at this stop. */
export const seSale = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.vista *, .nombres .aqui *, .titulo *, .idiomas a')]
  .filter((e) => !e.closest('.solo-voz, .largo, [aria-hidden]') && e.textContent?.trim() && getComputedStyle(e).visibility !== 'hidden' && Number(getComputedStyle(e).opacity) > 0)
  .map((e) => [e.textContent, e.getBoundingClientRect()] as const)
  .filter(([, r]) => r.width > 2 && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || r.top < -1)).map(([t]) => t));
export { expect };
