import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { contact } from '@/content/contact';
import { MAIL, WHATSAPP } from './press';
import { delata, muestras } from './datos-personales';
import { expect, test } from './fixtures';
import { abrir, MOVIL, PATH } from './samurai';

/*
 * Neither the owner's phone nor their email is written in the page (owner, 2026-12-22): not in sight, nor in the HTML,
 * the structured data, the metadata or the scripts. The buttons put each address together when they are pressed.
 */
const OUT = join(process.cwd(), 'out');
const ficheros = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? ficheros(join(dir, e.name)) : [join(dir, e.name)]));
const DE_TEXTO = /\.(html|js|mjs|css|txt|json|xml|svg|map|webmanifest)$/;

test('the scan catches the phone and the email however they are written', () => {
  for (const [forma, texto] of muestras) expect(delata(`${'a '.repeat(20)}${texto} b`), forma).not.toEqual([]);
  expect(delata('Escríbeme por WhatsApp. https://www.instagram.com/ 2027')).toEqual([]);
});

test('no file of the built page carries the phone or the email', () => {
  const todos = [...ficheros(join(OUT, 'galeria')), ...['galeria.html', 'galeria.txt'].map((f) => join(OUT, f)).filter(existsSync)].filter((f) =>
    DE_TEXTO.test(f),
  );
  const nombres = todos.map((f) => relative(OUT, f).split(sep).join('/'));
  expect(nombres.includes('galeria/index.html'), 'the page itself').toBe(true);
  expect(nombres.some((f) => /motor\/main-\w+\.js$/.test(f)), 'its engine').toBe(true);
  expect(todos.flatMap((f) => delata(readFileSync(f, 'utf8')).map((que) => `${relative(OUT, f)}: ${que}`))).toEqual([]);
});

test('nor does anything the page asks for, or the page once its buttons have been pressed', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLAnchorElement.prototype.click = () => {};
  });
  const textos: Promise<[string, string]>[] = [];
  page.on('response', (r) => {
    if (['document', 'script', 'stylesheet', 'fetch', 'xhr'].includes(r.request().resourceType()))
      textos.push(r.text().then((t): [string, string] => [r.url(), t], (): [string, string] => [r.url(), '']));
  });
  await abrir(page);
  for (const b of await page.locator('[data-contacto]').all()) await b.dispatchEvent('click');
  const leidos = await Promise.all(textos);
  expect(leidos.length).toBeGreaterThanOrEqual(2);
  expect(leidos.flatMap(([u, t]) => delata(t).map((que) => `${u}: ${que}`))).toEqual([]);
  expect(delata(await page.content())).toEqual([]);
});

test.describe('the buttons', () => {
  test.use(MOVIL);

  /** Where a press would take the visitor. */
  const destinos = async (page: import('@playwright/test').Page) => {
    await page.addInitScript(() => {
      const w = window as unknown as { destinos: string[] };
      w.destinos = [];
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        w.destinos.push(this.href);
      };
    });
    return () => page.evaluate(() => (window as unknown as { destinos: string[] }).destinos);
  };

  test('the one of the entrance opens WhatsApp with its message, before the motion engine arrives too', async ({ page }) => {
    const leer = await destinos(page);
    await page.route(/\/galeria\/motor\/main-/, () => {}); // held: it never answers
    await page.goto(PATH, { waitUntil: 'commit' });
    const b = page.locator('.barra').getByRole('button', { name: 'Escríbeme por WhatsApp' });
    await b.tap();
    const [href] = await leer();
    expect(href.startsWith(WHATSAPP)).toBe(true);
    expect(new URL(href).searchParams.get('text')).toMatch(/^Hola Jesús/);
  });

  test('the ones of «Quién soy» open WhatsApp and an email', async ({ page }) => {
    const leer = await destinos(page);
    await abrir(page);
    const quien = page.locator('.quien');
    await quien.getByRole('button', { name: 'Escríbeme por WhatsApp' }).tap();
    await quien.getByRole('button', { name: 'Escríbeme un correo' }).tap();
    const [wa, correo] = await leer();
    expect(wa.startsWith(WHATSAPP)).toBe(true);
    expect(correo).toBe(MAIL);
  });

  test('a press really leaves for WhatsApp', async ({ page }) => {
    await page.route('https://wa.me/**', (r) => r.fulfill({ contentType: 'text/html', body: 'WhatsApp' }));
    await page.goto(PATH);
    await page.locator('.barra [data-contacto]').tap();
    await page.waitForURL(/^https:\/\/wa\.me\//);
  });
});

test.describe('without JavaScript', () => {
  test.use({ ...MOVIL, javaScriptEnabled: false });

  test('LinkedIn and Instagram take their place', async ({ page }) => {
    await page.goto(PATH);
    await expect(page.locator('[data-contacto]:visible')).toHaveCount(0);
    for (const zona of ['.barra', '.quien']) {
      await expect(page.locator(zona).getByRole('link', { name: /LinkedIn/ })).toHaveAttribute('href', contact.linkedin);
      await expect(page.locator(zona).getByRole('link', { name: /Instagram/ })).toHaveAttribute('href', contact.instagram);
    }
  });

  test('on a narrow and very short screen both are whole', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 300 });
    await page.goto(PATH);
    for (const l of await page.locator('.barra .sin-js').all()) {
      const r = (await l.boundingBox())!;
      expect(r.x + r.width).toBeLessThanOrEqual(375);
    }
  });
});
