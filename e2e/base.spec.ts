import { readFileSync } from 'node:fs';
import { abre, estado, expect, HOME, LOCALES, PARADAS, pon, seSale, test } from './fixtures';

const TITLE = { es: 'Jesús García · Desarrollador web full-stack', ca: 'Jesús García · Desenvolupador web full-stack', en: 'Jesús García · Full-stack web developer' };
const SITE = 'https://jergasus.github.io';

for (const l of LOCALES) {
  test(`${l}: the page is there, in its language, with the world alive`, async ({ page }) => {
    await abre(page, HOME[l]);
    expect((await estado(page)).viva).toBe(true);
    await expect(page.locator('html')).toHaveAttribute('lang', l);
    await expect(page).toHaveTitle(TITLE[l]);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveAccessibleName('Jesús García');
    await expect(page.locator('h3')).toHaveText(['Le Tigre Cakes', 'SakurAI', 'JV Tournaments', 'QuestDay']);
  });

  test(`${l}: what search engines and a shared link say`, async ({ page, request }) => {
    const html = await (await request.get(HOME[l])).text();
    await page.goto(HOME[l]);
    const attr = (q: string, a = 'content') => page.locator(q).getAttribute(a);
    expect(await attr('link[rel=canonical]', 'href')).toBe(SITE + HOME[l]);
    for (const o of LOCALES) expect(await attr(`link[rel=alternate][hreflang=${o}]`, 'href')).toBe(SITE + HOME[o]);
    expect(await attr('link[hreflang=x-default]', 'href')).toBe(`${SITE}/`);
    expect(await attr('meta[name=robots]')).toBe('noindex, nofollow');
    expect(await attr('meta[property="og:title"]')).toBe(TITLE[l]);
    expect(await attr('meta[property="og:description"]')).toBe(await attr('meta[name=description]'));
    expect(await attr('meta[property="og:image"]')).toBe(`${SITE}/og/${l}.jpg`);
    expect((await request.get(`/og/${l}.jpg`)).headers()['content-type']).toBe('image/jpeg');
    const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent() as string);
    expect(ld).toMatchObject({ '@type': 'Person', name: 'Jesús García', url: SITE + HOME[l] });
    // the page is its own: none of Next's runtime, one module, and its CSS inside
    expect(html).not.toMatch(/\/_next\/|__next_f|rel="stylesheet"/);
    expect(html.match(/<script type="module"/g)).toHaveLength(1);
  });

  test(`${l}: nothing sticks out at any stop, on a small phone and on a laptop`, async ({ page }) => {
    for (const [width, height] of [[360, 640], [375, 812], [768, 1024], [1440, 900], [844, 390]]) {
      await page.setViewportSize({ width, height });
      await abre(page, HOME[l]);
      for (const p of PARADAS) {
        await pon(page, p);
        await page.waitForTimeout(40);
        expect(await seSale(page), `${width}×${height}, ${p}`).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}, ${p}`).toBe(true);
      }
    }
  });
}

test('the three languages are one press away, on the title', async ({ page }) => {
  await abre(page);
  const nav = page.getByRole('navigation', { name: 'Cambiar idioma' });
  await expect(nav.getByRole('link')).toHaveText(['ES Castellano', 'CA Català', 'EN English']);
  await nav.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(/\/en\/$/);
  await expect(page.getByRole('navigation', { name: 'Change language' }).locator('[aria-current]')).toContainText('EN');
  await page.waitForFunction(() => document.body.classList.contains('viva'));
  await pon(page, 'contacto');
  await expect(page.locator('.idiomas')).toBeHidden();
});

test('crawlers may read the page to find the noindex, and the sitemap has the three languages', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Allow: /');
  expect(robots).not.toContain('Disallow');
  const map = await (await request.get('/sitemap.xml')).text();
  expect([...map.matchAll(/<loc>([^<]+)</g)].map((m) => m[1])).toEqual(LOCALES.map((l) => SITE + HOME[l]));
  // Google Search Console asks for its file now and then: served as it is, and out of the sitemap
  expect(await (await request.get('/google19791a97193aa14c.html')).text()).toBe('google-site-verification: google19791a97193aa14c.html');
  expect(map).not.toContain('google');
  expect(JSON.parse(readFileSync('vercel.json', 'utf8')).headers[0].headers).toContainEqual({ key: 'X-Robots-Tag', value: 'noindex, nofollow' });
});
