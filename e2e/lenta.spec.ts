import { expect, test } from '@playwright/test';
import { press, WHATSAPP } from './press';
import { redLenta } from './red-lenta';

// A phone on a poor line (1.6 Mb/s, 150 ms): the words first, and nobody waits for the world to write to him.
test('on a slow line the name and the contact come at once, and the world arrives by itself', async ({ page }, info) => {
  test.setTimeout(45_000);
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(e.message));
  const red = await redLenta({ kbs: 200, ms: 150 });
  try {
    await page.goto(`${red.url}/`, { waitUntil: 'commit' });
    await expect(page.locator('h1')).toBeVisible();
    const nombre = await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime).then((h) => h.jsonValue());
    await page.waitForFunction(() => document.documentElement.classList.contains('con'));
    // one press of the menu away
    await page.locator('.titulo nav a[href$="#contacto"]').click({ timeout: 5000 });
    expect(await press(page.locator('[data-parada=contacto] .principal'))).toContain(WHATSAPP);
    await page.waitForFunction(() => document.body.classList.contains('viva'), null, { timeout: 30_000 });
    const mundo = await page.evaluate(() => performance.now());
    info.annotations.push({ type: 'slow line', description: `name ${Math.round(nombre as number)} ms, world ${Math.round(mundo)} ms` });
    console.log(info.project.name, info.annotations.at(-1)?.description);
    expect(nombre).toBeLessThan(1500);
    expect(errores).toEqual([]);
  } finally {
    red.cerrar();
  }
});
