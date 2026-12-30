import AxeBuilder from '@axe-core/playwright';
import { abre, estado, expect, HOME, LOCALES, PARADAS, pon, quieta, test } from './fixtures';

for (const l of LOCALES) test(`${l}: axe finds nothing at any stop (WCAG 2.2 AA)`, async ({ page }) => {
  test.setTimeout(90_000);
  await abre(page, HOME[l]);
  for (const p of PARADAS) {
    await pon(page, p);
    await page.waitForTimeout(300);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    // On phones the row of names goes over the touch area of a dot, on purpose. WCAG 2.5.8 allows a small target when
    // the same thing can be done with another control of the page: the menu, that row and the gestures lead there too.
    const quedan = violations.map((v) => ({ id: v.id, donde: v.nodes.filter((n) => !(v.id === 'target-size' && n.html.includes('<i></i><span>'))).map((n) => n.target.join(' ')) })).filter((v) => v.donde.length);
    expect(quedan, p).toEqual([]);
  }
});

test('the 404 and the plain page pass axe too', async ({ page, avisos }) => {
  await page.goto('/404.html');
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
  await page.route('**/caida/motor/*.js', (r) => r.abort());
  await page.goto('/');
  await expect(page.locator('html')).not.toHaveClass(/js/);
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  avisos.length = 0;
});

test('Tab goes through all of it, in order, and what takes the focus comes into sight', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari only walks through links when its own setting says so');
  test.setTimeout(120_000);
  await abre(page);
  const ido: string[] = [];
  for (let n = 0; n < 60; n++) {
    await page.keyboard.press('Tab');
    const f = await page.evaluate(() => { const e = document.activeElement as HTMLElement; return e === document.body ? '' : (e.closest('.cuenta') ? 'dots' : e.textContent?.trim() ?? ''); });
    expect(f, `after «${ido.at(-1)}» the focus is somewhere`).not.toBe('');
    if (f === 'dots') break;
    ido.push(f);
    await expect.poll(async () => (await estado(page)).viaja, { timeout: 15_000 }).toBe(false);
    await page.waitForTimeout(80);
    const visto = await page.evaluate(() => { const e = document.activeElement as HTMLElement, r = e.getBoundingClientRect(); return r.width > 2 && r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); });
    expect(visto, `«${f}» can be seen when it has the focus`).toBe(true);
  }
  expect(ido.slice(0, 3)).toEqual(['Quién soy', 'Mis webs', 'Contacto']);
  for (const t of ['EN English', 'Correo', 'LinkedIn', 'GitHub', 'Instagram', 'Volver al título']) expect(ido).toContain(t);
  expect(ido.filter((t) => t.startsWith('Ver la web')).length).toBeGreaterThan(0);
});

test('a screen reader is told where it is, and the focus goes with the menu', async ({ page }) => {
  await abre(page, '/en/');
  await page.locator('.titulo nav').getByRole('link', { name: 'Contact' }).press('Enter');
  await quieta(page, 'contacto');
  await expect(page.locator('[data-parada=contacto] h2')).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Want a website?, 7 of 7');
  await expect(page.locator('.cuenta [aria-current]')).toHaveAttribute('href', '#contacto');
});
