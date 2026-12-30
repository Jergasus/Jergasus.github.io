import { abre, expect, PARADAS, test } from './fixtures';

/*
 * The seven stops as they were approved (owner, 2026-12-28), and the only pictures to compare with. The engine draws
 * the frames one by one (window.__paso), so the petals and the wind are always in the same place.
 * Update them only after a change made on purpose, and look at them before committing them.
 */
test.describe('@visual', () => {
  for (const [ancho, alto] of [[375, 812], [768, 1024], [1440, 900]]) for (const [i, p] of PARADAS.entries()) test(`${p} ${ancho}`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: alto });
    await page.addInitScript(() => { (window as Window & { __paso?: boolean }).__paso = true; });
    await abre(page);
    await page.addStyleTag({ content: '* { transition: none !important; }' });
    await page.evaluate(async ({ p, web }) => {
      const c = (window as unknown as { __caida: { pon(o: object): void; avanza(dt: number): void; estado(): { pedidas: string[] } } }).__caida;
      c.pon({ entrada: 99, parada: p });
      for (let k = 0; web && k < 100 && !c.estado().pedidas.length; k++) await new Promise((r) => setTimeout(r, 50));
      for (let k = 0; k < 40; k++) c.avanza(0.05);
    }, { p, web: i > 1 && i < 6 });
    await page.waitForTimeout(400); // the picture of a web, once it has come
    await page.evaluate(() => (window as unknown as { __caida: { avanza(dt: number): void } }).__caida.avanza(1 / 60));
    await expect(page).toHaveScreenshot(`${p}-${ancho}.png`);
  });
});
