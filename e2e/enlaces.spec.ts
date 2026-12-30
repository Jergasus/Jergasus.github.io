import { estado, expect, test } from './fixtures';

for (const [vieja, nueva, parada] of [
  ['/galeria/', '/', 'titulo'], ['/trabajos/', '/#mis-webs', 'le-tigre-cakes'], ['/ca/treballs/', '/ca/#mis-webs', 'le-tigre-cakes'], ['/en/work/', '/en/#mis-webs', 'le-tigre-cakes'],
  ['/work/sakurai/', '/#sakurai', 'sakurai'], ['/en/work/questday/', '/en/#questday', 'questday'], ['/ca/work/rally-voley/', '/ca/#mis-webs', 'le-tigre-cakes'], ['/work/los-3-toboganes/', '/#mis-webs', 'le-tigre-cakes'],
]) test(`${vieja} still leads somewhere: ${nueva}`, async ({ page, baseURL }) => {
  await page.goto(vieja);
  await page.waitForURL(baseURL + nueva);
  await page.waitForFunction(() => document.body.classList.contains('viva'));
  expect((await estado(page)).parada).toBe(parada);
});

test('without JavaScript they lead on too', async ({ browser, baseURL }) => {
  const c = await browser.newContext({ javaScriptEnabled: false }), p = await c.newPage();
  await p.goto(`${baseURL}/en/work/sakurai/`);
  await p.waitForURL(`${baseURL}/en/#sakurai`);
  await c.close();
});

test('an address that does not exist says so in its language, and shows the way back', async ({ page, avisos }) => {
  for (const [url, h1, home] of [['/no-existe/', 'No se encuentra la página', '/'], ['/ca/no/', 'No es troba la pàgina', '/ca/'], ['/en/nope', 'Page not found', '/en/']]) {
    expect((await page.goto(url))?.status()).toBe(404);
    await expect(page.locator('main:visible h1')).toHaveText(h1);
    await expect(page.locator('main:visible a')).toHaveAttribute('href', home);
  }
  expect(avisos.filter((a) => !/404/.test(a))).toEqual([]);
  avisos.length = 0;
});
