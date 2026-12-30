import type { Page } from '@playwright/test';
import { abre, estado, expect, PARADAS, pedido, quieta, test } from './fixtures';

/** One flick of the wheel (or of a trackpad): a burst and its tail. */
async function rueda(page: Page, signo = 1) {
  await page.evaluate((s) => { for (const d of [40, 90, 60, 30, 10, 4]) window.dispatchEvent(new WheelEvent('wheel', { deltaY: d * s, cancelable: true, bubbles: true })); }, signo);
}

test('one gesture is one stop, forwards to the end and back', async ({ page }) => {
  test.setTimeout(90_000);
  await abre(page);
  const largo = await page.evaluate(() => history.length);
  for (const p of PARADAS.slice(1)) { await rueda(page); await quieta(page, p); await page.waitForTimeout(350); }
  await rueda(page, -1);
  await quieta(page, 'questday');
  // the address and the history stay as they were
  expect(new URL(page.url()).hash).toBe('');
  expect(await page.evaluate(() => history.length)).toBe(largo);
});

test('the keys do the same, and the end and the beginning are one key away', async ({ page }) => {
  await abre(page);
  await page.keyboard.press('ArrowDown');
  await quieta(page, 'quien-soy');
  await page.keyboard.press('End');
  await quieta(page, 'contacto');
  await page.keyboard.press('PageUp');
  await quieta(page, 'questday');
  await page.keyboard.press('Home');
  await quieta(page, 'titulo');
});

test('the menu goes straight there, writes the address, and back returns', async ({ page }) => {
  await abre(page);
  await page.locator('.titulo nav').getByRole('link', { name: 'Mis webs' }).click();
  await quieta(page, 'le-tigre-cakes');
  await expect(page).toHaveURL(/#mis-webs$/);
  await page.locator('.nombres').getByRole('link', { name: 'JV Tournaments', exact: true }).click();
  await quieta(page, 'jv-tournaments');
  await expect(page.locator('.nombres li.aqui h3')).toHaveText('JV Tournaments');
  await page.goBack();
  await quieta(page, 'le-tigre-cakes');
  await page.goBack();
  await quieta(page, 'titulo');
  await page.goForward();
  await quieta(page, 'le-tigre-cakes');
});

test('reloading stays where it was', async ({ page }) => {
  await abre(page);
  await page.keyboard.press('End');
  await quieta(page, 'contacto');
  await page.reload();
  await page.waitForFunction(() => document.body.classList.contains('viva'));
  await quieta(page, 'contacto');
});

test('an address with its stop opens there, also the ones of before', async ({ page }) => {
  for (const [hash, p] of [['#sakurai', 'sakurai'], ['#contacto', 'contacto'], ['#tu-negocio', 'contacto'], ['#retrato', 'quien-soy'], ['#no-existe', 'titulo']]) {
    await page.goto('about:blank');
    await abre(page, `/en/${hash}`);
    expect((await estado(page)).parada, hash).toBe(p);
  }
});

test('each web says what it is, and opens apart', async ({ page }) => {
  await abre(page);
  const que = await page.locator('.obra .que').allTextContents();
  expect(que).toEqual(['Propuesta de diseño: el negocio no la ha encargado.', 'Producto propio', 'Producto propio', 'Producto propio']);
  const ver = page.locator('.obra .ver');
  expect(await ver.evaluateAll((a) => a.map((e) => [(e as HTMLAnchorElement).href, (e as HTMLAnchorElement).target, (e as HTMLAnchorElement).rel]))).toEqual([
    'https://le-tigre-cakes.vercel.app/', 'https://www.getsakurai.com/es/', 'https://jv-tournaments.questday.workers.dev/', 'https://playquestday.com/',
  ].map((u) => [u, '_blank', 'noopener']));
});

test('he is one picture and one gust, and of the webs only the video of the one in sight is asked for', async ({ page }) => {
  await abre(page);
  await page.keyboard.press('ArrowDown');
  await quieta(page, 'quien-soy');
  await page.waitForTimeout(1500);
  const { suyos, videos } = await pedido(page);
  expect(suyos.map((q) => q.replace(/^.*\/|(-movil)?\.\w+$/g, '')).sort()).toEqual(['reja', 'yo-entero']);
  expect(videos.map((q) => q.replace(/^.*\/|(-movil)?\.\w+$/g, ''))).toEqual(['rafaga']);
  await page.locator('.cuenta a').nth(2).evaluate((a: HTMLElement) => a.click());
  await quieta(page, 'le-tigre-cakes');
  await expect.poll(async () => (await estado(page)).videos).toEqual(['le-tigre-cakes']);
});

test.describe('with a finger', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });
  test('a swipe is one stop', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chromium can be given real touches');
    await abre(page);
    const cdp = await page.context().newCDPSession(page);
    const punto = (y: number) => [{ x: 190, y }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: punto(600) });
    for (const y of [570, 530, 480, 430]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: punto(y) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await quieta(page, 'quien-soy');
  });
});
