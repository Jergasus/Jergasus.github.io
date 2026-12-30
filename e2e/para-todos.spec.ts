import { devices } from '@playwright/test';
import { abre, estado, expect, HOME, LOCALES, PARADAS, quieta, test } from './fixtures';
import { press, WHATSAPP } from './press';

const vistos = async (page: import('@playwright/test').Page) => page.evaluate(() => performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname));

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('every stop is reached by a fade, and nothing plays', async ({ page }) => {
    await abre(page);
    for (const p of PARADAS.slice(1)) {
      await page.keyboard.press('ArrowDown');
      await expect.poll(async () => { const e = await estado(page); return `${e.parada} ${e.libre} ${e.viaja}`; }).toBe(`${p} true false`);
    }
    await expect(page.locator('[data-parada=contacto] .principal')).toBeVisible();
    expect(await vistos(page)).not.toContainEqual(expect.stringMatching(/\.mp4$/));
  });
});

test('without WebGL the same picture is there, still, with everything to read and press', async ({ page }) => {
  await page.addInitScript(() => {
    const suyo = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, k: string, ...r: unknown[]) { return /webgl/.test(k) ? null : (suyo as (...a: unknown[]) => unknown).call(this, k, ...r); } as typeof suyo;
  });
  await abre(page);
  await expect(page.locator('body')).toHaveClass(/quieta/);
  await expect.poll(() => page.locator('.fondo').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(500);
  for (const p of PARADAS.slice(1)) { await page.keyboard.press('ArrowDown'); await quieta(page, p); }
  expect(await press(page.locator('[data-parada=contacto] .principal'))).toContain(WHATSAPP);
});

test('saving data: the world is there, and no video is asked for', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'connection', { value: { saveData: true } }); });
  await abre(page, '/#sakurai');
  await page.waitForTimeout(1500);
  const v = await vistos(page);
  expect(v).toContainEqual(expect.stringMatching(/sakurai-\w+\.avif$/));
  expect(v).not.toContainEqual(expect.stringMatching(/\.mp4$/));
});

/** The plain page: everything, one part under the other, and it scrolls. */
async function llana(page: import('@playwright/test').Page, l: keyof typeof HOME) {
  expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight * 1.5)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const q of ['h1', '.frase', '[data-parada=quien-soy] h2', '.datos dd:last-child', '#t-webs', '.obra h3 >> nth=0', '.obra .ver >> nth=3', '[data-parada=contacto] h2', `.vias a >> nth=0`, `.idiomas a[lang=${l}]`]) {
    await page.locator(q).scrollIntoViewIfNeeded();
    await expect(page.locator(q), q).toBeInViewport();
    expect(await page.locator(q).evaluate((e) => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!t && (e.contains(t) || t.contains(e)); }), `${q} is not covered`).toBe(true);
  }
}

for (const l of LOCALES) test.describe(`${l}: without JavaScript`, () => {
  test.use({ javaScriptEnabled: false });
  test('the page can be read whole, and LinkedIn, GitHub and Instagram are there', async ({ page }) => {
    for (const vista of [devices['iPhone 15'].viewport, { width: 1440, height: 900 }]) {
      await page.setViewportSize(vista);
      await page.goto(HOME[l]);
      for (const q of ['h1', '.datos', '.obra >> nth=3', '[data-parada=contacto]', '.vias a >> nth=2']) await expect(page.locator(q)).toBeVisible();
      // buttons that would do nothing are not shown
      await expect(page.locator('[data-contact]:visible')).toHaveCount(0);
      await expect(page.locator('.cuenta, .pista, .enlace').locator('visible=true')).toHaveCount(0);
    }
  });
});

test('if the engine breaks or does not arrive, the plain page stays, and the contact works', async ({ page, avisos }) => {
  for (const mal of ['throw new Error("broken")', null]) {
    await page.route('**/caida/motor/*.js', (r) => (mal ? r.fulfill({ contentType: 'text/javascript', body: mal }) : r.abort()));
    await page.goto('/ca/');
    await expect(page.locator('html')).not.toHaveClass(/js/);
    await llana(page, 'ca');
    expect(await press(page.locator('[data-parada=contacto] .principal'))).toContain(WHATSAPP);
    await page.unroute('**/caida/motor/*.js');
  }
  // the break is the one of this test, and nothing else
  expect(avisos.filter((a) => !/broken|motor|Failed to load|failed|aborted|network/i.test(a))).toEqual([]);
  avisos.length = 0;
});
