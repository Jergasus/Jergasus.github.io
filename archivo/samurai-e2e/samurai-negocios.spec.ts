import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { contact } from '@/content/contact';
import { WHATSAPP } from './press';
import { MENSAJE_NEGOCIO } from '@/features/samurai/negocios-textos';
import { expect, test } from './fixtures';
import { abrir, ANCHO, asentar, errores, ir, marcas, MOVIL, PATH } from './samurai';

/*
 * «Para negocios», «La tinta que inunda el papel» (owner, 2026-12-22): paper when it comes in; a drop, and its ink soaks
 * the sheet round the title; then everything in its place. Driven through window.__samurai.negocios.
 */
const TEXTOS = [
  '08',
  'El siguiente',
  'Una web para tu negocio',
  'A medida, con tus fotos, tus productos y tu estilo. La hago yo, y hablas siempre conmigo.',
  'Pensada para el móvil, con tu horario, cómo llegar y un botón para que te escriban.',
  'Me escribes',
  'Me cuentas qué negocio tienes y qué necesitas.',
  'Te enseño una propuesta',
  'La ves antes de decidir.',
  'La termino y la publico',
  'Solo si te gusta.',
  'Te paso un presupuesto cerrado antes de empezar.',
];
const suyas = (page: Page) => page.evaluate(() => window.__samurai!.negocios.marcas());
const momento = (page: Page) =>
  page.evaluate(() => {
    const n = window.__samurai!.negocios;
    return { m: n.momento.map((v) => Math.round(v * 100) / 100), modo: n.modo, gpu: n.gpu, tinta: document.querySelector<HTMLElement>('.negocios')!.dataset.tinta };
  });
const lista = (page: Page) => expect.poll(() => page.evaluate(() => window.__samurai!.negocios.gpu), { timeout: 15_000 }).toBe('lista');
/** Opens the page on the last work of the index, with the ink ready. */
async function alBorde(page: Page) {
  await abrir(page);
  await ir(page, (await marcas(page)).at(-1)!);
  await lista(page);
}
/** On each frame: how far down the sheet's top is, and what it shows; `tinta`: there is ink half way on it. */
const grabar = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __f: { top: number; quien: number; tinta: string; m: [number, number]; vacia: boolean }[] };
    w.__f = [];
    const sec = document.querySelector<HTMLElement>('.negocios')!, quien = document.querySelector('.quien')!, letras = sec.querySelector('.n-letras')!;
    const f = () => {
      const fondo = getComputedStyle(sec.querySelector('.n-escena')!).backgroundColor;
      w.__f.push({
        top: sec.getBoundingClientRect().top, quien: quien.getBoundingClientRect().top, tinta: sec.dataset.tinta!, m: [...window.__samurai!.negocios.momento] as [number, number],
        // black with no title on it
        vacia: fondo === 'rgb(20, 20, 18)' && getComputedStyle(letras).opacity === '0',
      });
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
const grabado = (page: Page) => page.evaluate(() => (window as unknown as { __f: { top: number; quien: number; tinta: string; m: [number, number]; vacia: boolean }[] }).__f);
/** A hard gesture: the page goes to y in `ms`, as a flick does, faster at first. */
const lanzar = (page: Page, y: number, ms: number) =>
  page.evaluate(([y, ms]) => new Promise<void>((ya) => {
    const y0 = scrollY, t0 = performance.now();
    document.documentElement.style.scrollSnapType = 'none';
    const f = (t: number) => {
      const u = Math.min(1, Math.max(0, (t - t0) / ms));
      scrollTo({ top: y0 + (y - y0) * (1 - (1 - u) ** 2), behavior: 'instant' });
      if (u < 1) requestAnimationFrame(f);
      else {
        document.documentElement.style.scrollSnapType = '';
        ya();
      }
    };
    requestAnimationFrame(f);
  }), [y, ms]);

test('it says exactly the owner\'s words, its number goes on from the works, and there is no price', async ({ page }) => {
  await abrir(page);
  const sec = page.locator('.negocios');
  expect(await sec.locator('.n-num, .n-etq, h2 .sr, p.n-intro, p.n-lleva, .n-pasos b, .n-pasos span, .n-precio').evaluateAll((es) => es.map((e) => e.textContent!.replace(/\s+/g, ' ').trim()))).toEqual(TEXTOS);
  await expect(sec.getByRole('heading', { level: 2 })).toHaveAccessibleName('Una web para tu negocio');
  await expect(sec.getByRole('button')).toHaveText(/^Cuéntame tu negocio\s+WhatsApp/);
  expect(await page.locator('.lista2 > article').count()).toBe(Number(TEXTOS[0]) - 1);
  expect(await sec.innerText()).not.toMatch(/€|euros|\bIVA\b|client[ea]/i);
});

for (const [nombre, use, movil] of [['on a phone (390, touch)', MOVIL, true], ['wide (1440)', ANCHO, false]] as const) {
  test.describe(nombre, () => {
    test.use(use);
    test.skip(({ browserName }) => browserName === 'webkit' && !movil, 'WebKit runs as an iPhone');

    test('bare paper before; black with the title on its first stop; everything on the second; and back', async ({ page }) => {
      const err = errores(page);
      await alBorde(page);
      const [titulo, todo] = await suyas(page);
      expect(await momento(page)).toMatchObject({ m: [0, 0], tinta: 'papel' });
      await ir(page, titulo);
      expect(await momento(page)).toEqual({ m: [1, 0], modo: 'tinta', gpu: 'lista', tinta: 'negra' });
      await expect(page.locator('.negocios .n-boton.con-js')).toHaveCSS('pointer-events', 'none');
      await ir(page, todo);
      expect(await momento(page)).toEqual({ m: [1, 1], modo: 'tinta', gpu: 'lista', tinta: 'negra' });
      for (const t of await page.locator('.negocios [data-e]').all()) await expect(t).toHaveCSS('opacity', '1');
      await expect(page.locator('.negocios .n-boton.con-js')).toHaveCSS('pointer-events', 'auto');
      await ir(page, (await marcas(page)).at(-1)!);
      expect(await momento(page)).toMatchObject({ m: [0, 0], tinta: 'papel' });
      expect(err).toEqual([]);
    });

    test('its stops are between the last work and «Quién soy», and the browser snaps to them on a phone', async ({ page }) => {
      await abrir(page);
      const ys = [(await marcas(page)).at(-1)!, ...(await suyas(page)), await page.evaluate(() => window.__samurai!.trabajos!.quien())];
      expect(ys).toHaveLength(4);
      for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1]);
      const puestas = await page.locator('.n-topes i:not([hidden])').evaluateAll((is) => is.map((i) => [i.getBoundingClientRect().top + scrollY, getComputedStyle(i).scrollSnapStop]));
      expect(puestas).toEqual([[expect.closeTo(ys[1], 0), 'always'], [expect.closeTo(ys[2], 0), 'always']]);
      // little of nothing between the last work and the sheet: the page moves as soon as it is scrolled
      const H = page.viewportSize()!.height;
      await page.addStyleTag({ content: 'html { scroll-snap-type: none !important; }' });
      await ir(page, ys[0] + H * 0.3);
      expect((await page.locator('.negocios').boundingBox())!.y).toBeLessThan(H * 0.85);
    });

    test('however hard the gesture up, the sheet never leaves with ink half way', async ({ page }) => {
      await alBorde(page);
      const antes = (await marcas(page)).at(-1)!, ys = await suyas(page);
      for (const [desde, ms] of [[ys[1], 160], [ys[1], 400], [ys[0], 90], [ys[0], 300]]) {
        await ir(page, desde);
        await expect.poll(async () => (await momento(page)).m[0]).toBe(1);
        await grabar(page);
        await lanzar(page, antes, ms);
        await asentar(page);
        const f = await grabado(page);
        expect(f.some((x) => x.top > 40), 'it left').toBe(true);
        expect(f.filter((x) => x.top > 1 && x.tinta !== 'papel').map((x) => `${Math.round(x.top)} px down: ${x.tinta} ${x.m}`), `in ${ms} ms from ${desde}`).toEqual([]);
      }
    });

    test('nor down: it is finished before «Quién soy» covers it', async ({ page }) => {
      await alBorde(page);
      const quien = await page.evaluate(() => window.__samurai!.trabajos!.quien()), H = page.viewportSize()!.height;
      await grabar(page);
      await lanzar(page, quien, 500);
      await asentar(page);
      const mal = (await grabado(page)).filter((x) => x.quien < H * 0.98 && x.quien > 0 && (x.tinta !== 'negra' || x.m[1] < 1));
      expect(mal).toEqual([]);
    });

    for (const [caso, romper] of [
      ['the sums are not ready', (page: Page) => page.route(/\/motor\/papel-/, () => {})],
      ['the sums do not arrive', (page: Page) => page.route(/\/motor\/papel-/, (r) => r.abort())],
      ['there is no WebGL2', (page: Page) =>
        page.addInitScript(() => {
          const g = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown;
          HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
            return a[0] === 'webgl2' ? null : g.apply(this, a);
          } as typeof HTMLCanvasElement.prototype.getContext;
        })],
    ] as const)
      test(`when ${caso}, a plain step to black with its title, and everything after`, async ({ page }) => {
        const err = errores(page, true);
        await romper(page);
        await abrir(page);
        const [titulo, todo] = await suyas(page);
        await ir(page, (await marcas(page)).at(-1)!);
        await grabar(page);
        await ir(page, titulo);
        expect(await momento(page)).toMatchObject({ m: [1, 0], modo: 'paso', tinta: 'negra' });
        await expect(page.locator('.n-letras')).toHaveCSS('opacity', '1');
        await expect(page.locator('.n-escena')).toHaveCSS('background-color', 'rgb(20, 20, 18)');
        await ir(page, todo);
        await expect(page.locator('.negocios [data-e="5"]')).toHaveCSS('opacity', '1');
        const f = await grabado(page);
        expect(f.filter((x) => x.vacia || x.tinta === 'moja')).toEqual([]);
        await ir(page, (await marcas(page)).at(-1)!);
        await expect(page.locator('.n-escena')).toHaveCSS('background-color', 'rgb(238, 236, 231)');
        expect(err).toEqual([]);
      });

    test('the letters stay where they are as the ink comes: the ones it draws are on top of the page’s own', async ({ page }) => {
      await alBorde(page);
      await page.addStyleTag({ content: 'html { scroll-snap-type: none !important; }' });
      const [titulo] = await suyas(page), alto = page.viewportSize()!.height;
      // the columns with ink of each digit, on the screen
      const cifras = async () => {
        const r = await page.locator('.n-num').evaluate((e) => { const b = e.getBoundingClientRect(); return { x: Math.floor(b.x) - 3, y: Math.floor(b.y), width: 72, height: Math.floor(b.height) }; });
        const { data, info } = await sharp(await page.screenshot({ clip: r })).greyscale().raw().toBuffer({ resolveWithObject: true });
        const bordes: number[] = [];
        let antes = false;
        for (let x = 0; x < info.width; x++) {
          let tinta = false;
          for (let y = 0; y < info.height; y++) tinta ||= Math.abs(data[y * info.width + x] - data[0]) > 110;
          if (tinta !== antes) bordes.push(x / (info.width / r.width));
          antes = tinta;
        }
        return bordes;
      };
      await ir(page, titulo);
      const negra = await cifras();
      expect(negra).toHaveLength(4);
      for (let k = 0.6; k > 0.1 && (await momento(page)).tinta !== 'moja'; k -= 0.1) await ir(page, titulo - alto * k);
      expect((await momento(page)).tinta).toBe('moja');
      const moja = await cifras();
      expect(moja).toHaveLength(4);
      moja.forEach((x, i) => expect(Math.abs(x - negra[i]), `${moja} against ${negra}`).toBeLessThan(0.6));
    });

    test('the graphics card is lost half way (the system takes it back): black with its title, and ink again later', async ({ page }) => {
      await alBorde(page);
      const [titulo] = await suyas(page), antes = (await marcas(page)).at(-1)!;
      await page.addStyleTag({ content: 'html { scroll-snap-type: none !important; }' });
      await ir(page, titulo - page.viewportSize()!.height * 0.2);
      expect((await momento(page)).tinta).toBe('moja');
      await page.locator('.n-tinta').evaluate((c) => (c as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
      await expect.poll(async () => (await momento(page)).tinta).toBe('negra');
      await expect(page.locator('.n-letras')).toHaveCSS('opacity', '1');
      await ir(page, antes);
      await lista(page);
      await ir(page, titulo);
      expect(await momento(page)).toMatchObject({ modo: 'tinta', tinta: 'negra' });
    });

    test('the graphics card gets its memory back when the section is far, and it is ready again when it is near', async ({ page }) => {
      await alBorde(page);
      const lienzo = () => page.locator('.n-tinta').evaluate((c) => (c as HTMLCanvasElement).width * (c as HTMLCanvasElement).height);
      expect(await lienzo()).toBeGreaterThan(1e5);
      await ir(page, 0);
      expect((await momento(page)).gpu).toBe('no');
      expect(await lienzo()).toBe(1);
      const [, todo] = await suyas(page);
      await ir(page, todo);
      await lista(page);
      await ir(page, await page.evaluate(() => document.documentElement.scrollHeight - innerHeight));
      expect((await momento(page)).gpu).toBe('no');
      await ir(page, todo);
      await lista(page);
      await expect(page.locator('.n-tinta')).toHaveCount(1);
    });

    test('a link to #negocios opens it finished, without the entrance, which is still to be seen', async ({ page }) => {
      const err = errores(page);
      await page.goto(`${PATH}#negocios`);
      await page.waitForFunction(() => window.__samurai?.trabajos?.listo === true);
      await grabar(page);
      await page.waitForTimeout(500);
      await asentar(page);
      const [, todo] = await suyas(page);
      expect(Math.abs((await page.evaluate(() => scrollY)) - todo)).toBeLessThanOrEqual(2);
      expect(await momento(page)).toMatchObject({ m: [1, 1], tinta: 'negra' });
      expect((await grabado(page)).filter((x) => x.m[0] < 1 || x.m[1] < 1), 'never half way').toEqual([]);
      expect(await page.evaluate(() => sessionStorage.getItem('entrada'))).toBeNull();
      // and from the page itself
      await ir(page, 0);
      await page.evaluate(() => {
        history.replaceState(null, '', location.pathname);
        location.hash = 'negocios';
      });
      await expect.poll(async () => (await momento(page)).m).toEqual([1, 1]);
      await asentar(page);
      expect(Math.abs((await page.evaluate(() => scrollY)) - todo)).toBeLessThanOrEqual(2);
      expect(err).toEqual([]);
    });

    test('axe finds nothing on either stop, and nothing scrolls sideways', async ({ page }) => {
      await abrir(page);
      for (const y of await suyas(page)) {
        await ir(page, y);
        const r = await new AxeBuilder({ page }).include('.negocios').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        // the texts still to come are not there to be read yet
        expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
      }
    });
  });
}

test('its sums wait for the entrance to be over, and the page asks for nothing of it before', async ({ page }) => {
  const pedidas: string[] = [];
  page.on('request', (r) => /papel-/.test(r.url()) && pedidas.push(r.url()));
  await page.goto(PATH);
  await page.waitForFunction(() => window.__samurai?.entrada.fase === 'giro');
  await page.waitForTimeout(1500);
  expect(pedidas).toEqual([]);
  await page.locator('.saltar').click();
  await expect.poll(() => pedidas.length).toBe(1);
  expect((await momento(page)).gpu, 'the graphics card waits for the index').toBe('no');
});

// the heights are the ones Safari leaves with its bars out
for (const [width, height] of [[375, 629], [390, 664], [430, 739], [768, 1024], [1280, 640], [1440, 900], [1920, 1000]])
  test(`at ${width}×${height} all of it is on one screen, and no text is cut`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await abrir(page);
    const ys = await suyas(page);
    expect(ys).toHaveLength(2);
    await ir(page, ys[1]);
    const fuera = await page.locator('.negocios').evaluate((s) =>
      [...s.querySelectorAll<HTMLElement>('.n-num, .n-etq, .n-intro, .n-lleva, .n-pasos b, .n-pasos span, .n-precio, .n-boton.con-js, .n-titulo canvas')].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.height > 0 && (r.left < 0 || r.right > innerWidth + 0.5 || r.top < 0 || r.bottom > innerHeight + 0.5);
      }).map((e) => `${e.className} ${e.textContent}`),
    );
    expect(fuera).toEqual([]);
    // and no text over another
    const cajas = await page.locator('.negocios').evaluate((s) =>
      [...s.querySelectorAll<HTMLElement>('.n-letras, .n-intro, .n-lleva, .n-pasos li, .n-precio, .n-boton.con-js')].map((e) => {
        const r = e.getBoundingClientRect();
        return { que: e.className || e.textContent!, x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
      }).filter((r) => r.y1 > r.y0),
    );
    for (const [i, a] of cajas.entries()) for (const b of cajas.slice(i + 1)) expect(a.x0 < b.x1 - 1 && b.x0 < a.x1 - 1 && a.y0 < b.y1 - 1 && b.y0 < a.y1 - 1, `${a.que} / ${b.que}`).toBe(false);
  });

for (const [width, height] of [[375, 553], [320, 454], [844, 340]])
  test(`at ${width}×${height}, too low for all of it, the rest goes past and its button is seen whole on its last stop`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await abrir(page);
    await ir(page, (await suyas(page)).at(-1)!);
    await expect(page.locator('.n-boton.con-js')).toBeInViewport({ ratio: 1 });
    expect((await momento(page)).m).toEqual([1, 1]);
  });

test('on a very short screen it is still, finished, one block of the page', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 290 });
  await abrir(page);
  await expect(page.locator('.negocios')).toHaveClass(/n-quieta/);
  await expect(page.locator('.n-escena')).toHaveCSS('position', 'relative');
  await page.locator('.n-boton.con-js').scrollIntoViewIfNeeded();
  await expect(page.locator('.n-boton.con-js')).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('.negocios')).not.toHaveClass(/n-quieta/);
});

test.describe('turning the phone', () => {
  test.use(MOVIL);
  test('on everything in its place, it stays there, there and back', async ({ page }) => {
    await abrir(page);
    await ir(page, (await suyas(page)).at(-1)!);
    for (const [width, height] of [[844, 390], [390, 844], [844, 290], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(500);
      await asentar(page);
      // too short for the stages, it is a block taller than the screen: its start
      await expect(page.locator(height < 300 ? '.n-num' : '.n-boton.con-js'), `${width}×${height}`).toBeInViewport({ ratio: 1 });
      expect((await momento(page)).m).toEqual([1, 1]);
    }
  });
});

test.describe('by keyboard', () => {
  test.use(ANCHO);
  test.skip(({ browserName }) => browserName === 'webkit', 'Safari skips buttons on Tab by default');
  test('Page Down goes through its stops', async ({ page }) => {
    await abrir(page);
    await ir(page, (await marcas(page)).at(-1)!);
    for (const y of await suyas(page)) {
      await page.keyboard.press('PageDown');
      await asentar(page);
      expect(await page.evaluate(() => scrollY)).toBeCloseTo(y, 0);
    }
  });
});

test.describe('its button', () => {
  test.use(MOVIL);
  test("opens WhatsApp with the business's message", async ({ page }) => {
    await page.addInitScript(() => {
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        (window as unknown as { destino: string }).destino = this.href;
      };
    });
    await page.goto(`${PATH}#negocios`);
    await page.waitForFunction(() => window.__samurai?.trabajos?.listo === true);
    await asentar(page);
    await page.locator('.negocios').getByRole('button').tap();
    const href = await page.evaluate(() => (window as unknown as { destino: string }).destino);
    expect(href.startsWith(WHATSAPP)).toBe(true);
    expect(new URL(href).searchParams.get('text')).toBe(MENSAJE_NEGOCIO);
    expect(MENSAJE_NEGOCIO).toBe('Hola Jesús, tengo un negocio y me gustaría hablar de una web. Se llama…');
  });
});

for (const [nombre, use] of [['phone', MOVIL], ['wide', ANCHO]] as const) {
  test.describe(`${nombre}, still`, () => {
    test.use(use);
    test('with reduced motion everything is in its place, and there is no ink to work out', async ({ page }) => {
      const err = errores(page), pedidas: string[] = [];
      page.on('request', (r) => /papel-/.test(r.url()) && pedidas.push(r.url()));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`${PATH}#negocios`);
      await page.waitForFunction(() => window.__samurai?.modo === 'reducido');
      await page.waitForTimeout(400);
      expect(await momento(page)).toEqual({ m: [1, 1], modo: 'paso', gpu: 'no', tinta: 'negra' });
      expect(Math.abs((await page.locator('.negocios').boundingBox())!.y)).toBeLessThanOrEqual(2);
      for (const t of await page.locator('.negocios [data-e]').all()) await expect(t).toHaveCSS('opacity', '1');
      await expect(page.locator('.n-letras')).toHaveCSS('opacity', '1');
      expect(pedidas).toEqual([]);
      expect(err).toEqual([]);
    });

    test.describe('without JavaScript', () => {
      test.use({ javaScriptEnabled: false });
      test('the title in letters, all its texts, and Instagram instead of WhatsApp', async ({ page }) => {
        await page.goto(`${PATH}#negocios`);
        const sec = page.locator('.negocios');
        await expect(sec.locator('.n-fijo')).toBeVisible();
        await expect(sec.locator('.n-fijo')).toHaveText('Una web para tu negocio');
        await expect(sec.locator('canvas:visible')).toHaveCount(0);
        await expect(sec.locator('.n-precio')).toBeVisible();
        const a = sec.getByRole('link');
        await expect(a).toHaveText(/^Cuéntame tu negocio\s+Instagram/);
        await expect(a).toHaveAttribute('href', contact.instagram);
        await expect(sec.locator('button:visible')).toHaveCount(0);
        await expect(sec).toBeInViewport();
      });
    });
  });
}
