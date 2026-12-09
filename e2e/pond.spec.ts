import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { HUB } from '@/features/film/hub';
import { RISE_BREAK } from '@/features/film/diveTimeline';
import { POND } from '@/features/film/plaza';
import { expect, test } from './fixtures';

// Task 5b (spec §8h/§8i): the koi pond dive. A tap on the pond (or its key in the plaza's list) drops ink in
// the water and the camera sinks after it; under the water: the bio, "Construyendo ahora" and the contact.
// Close, Esc and Back surface to the plaza, at the pan it was left.

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };
const read = (l: string) => JSON.parse(readFileSync(join(process.cwd(), `messages/${l}.json`), 'utf8'));
const LOCALES = [
  { locale: 'es', prefix: '', m: read('es') },
  { locale: 'ca', prefix: '/ca', m: read('ca') },
  { locale: 'en', prefix: '/en', m: read('en') },
];

const state = (page: Page) =>
  page.evaluate(() => ({
    open: window.__film!.pond.open,
    t: window.__film!.pond.t,
    pond: document.documentElement.dataset.pond ?? '',
    pan: { ...window.__film!.hub.target },
    calls: window.__film!.drawCalls,
    maxCalls: window.__film!.maxDrawCalls,
    eye: [...window.__film!.eye],
    school: { ...window.__film!.pond.school },
  }));

async function atPlaza(page: Page, prefix = '') {
  await page.goto(`${prefix}/#plaza`);
  await expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
  await expect(page.locator('html')).toHaveAttribute('data-hub', '', READY);
  await expect.poll(() => page.evaluate(() => window.__film!.hub.hinted && window.__film!.hub.peek === 0), READY).toBe(true);
}
/** The pond's middle on screen. */
async function pondCentre(page: Page) {
  const pts = await page.evaluate(() => [...window.__film!.pond.pts]);
  expect(pts.length).toBeGreaterThanOrEqual(6);
  let x = 0, y = 0;
  for (let i = 0; i < pts.length; i += 2) [x, y] = [x + pts[i], y + pts[i + 1]];
  return { x: x / (pts.length / 2), y: y / (pts.length / 2) };
}
async function dive(page: Page) {
  const c = await pondCentre(page);
  await page.mouse.click(c.x, c.y);
  await expect(page.locator('html')).toHaveAttribute('data-pond', 'open', READY);
  await expect(page.locator('[data-pond-panel]')).toHaveAttribute('role', 'dialog');
}
async function surfaced(page: Page, pan: { x: number; z: number }) {
  await expect.poll(async () => (await state(page)).pond, READY).toBe('');
  const s = await state(page);
  expect(s.open).toBe(false);
  expect(s.pan).toEqual(pan);
  expect(new URL(page.url()).search).toBe('');
  await expect(page.locator('[data-pond-panel]')).not.toHaveAttribute('role', 'dialog');
}

for (const { locale, prefix, m } of LOCALES) {
  test(`${locale}: a tap on the pond dives; under the water, the bio, what I am building and every way to reach me`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await atPlaza(page, prefix);
    await dive(page);
    expect(new URL(page.url()).search).toBe('?estanque');
    const panel = page.locator('[data-pond-panel]');
    await expect(panel.getByRole('heading', { level: 2, name: 'Jesús García' })).toBeVisible();
    await expect(panel.getByText(m.about.bio)).toBeVisible();
    await expect(panel.getByText(m.footer.building)).toBeVisible();
    for (const href of ['mailto:', 'https://wa.me/34633732440', 'linkedin.com', 'github.com']) await expect(panel.locator(`a[href*="${href}"]`).first(), href).toBeVisible();
    // every new-tab link under the water says so too, Instagram included (review n1)
    for (const href of ['instagram.com', 'linkedin.com', 'github.com']) await expect(panel.locator(`a[href*="${href}"] .sr-only`).first(), href).toHaveText(new RegExp(m.works.newTab));
    await expect(panel.locator('form')).toBeVisible();
    await expect(panel.getByRole('button', { name: m.film.pond.close })).toBeVisible();
    // the dive stays within the budgets
    expect((await state(page)).maxCalls).toBeLessThan(60);
  });
}

for (const how of ['close', 'Escape', 'Back'] as const) {
  test(`${how} surfaces to the plaza at the same pan`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await atPlaza(page);
    const pan = (await state(page)).pan;
    await dive(page);
    if (how === 'close') await page.locator('[data-pond-close]').click();
    if (how === 'Escape') await page.keyboard.press('Escape');
    if (how === 'Back') await page.goBack();
    await surfaced(page, pan);
  });
}

// Task 6c, motion audit 17: the panel comes in over 600 ms and leaves in 240 ms (its blocks in 200 ms): the exit
// answers the click, quicker than the entrance.
test('the panel leaves quicker than it came', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  await dive(page);
  const panel = page.locator('[data-pond-panel]');
  const dur = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(await dur('[data-pond-panel]')).toMatch(/^0\.6s/);
  await page.keyboard.press('Escape');
  await expect.poll(() => dur('[data-pond-panel]')).toMatch(/^0\.24s/);
  expect(await dur('.pond-about > *')).toBe('0.2s, 0.2s');
  await expect(panel).toBeHidden(READY);
});

// Re-review 6a-2, I-1: a dive puts the focus on the pond's heading; surfacing after a tap (by the close, Esc or Back)
// must give the plaza back whole: html[data-hub], its bar and the pill shown, and the next tap on a stall taken. A
// finger, in Chromium and WebKit (Safari's tapped buttons take no focus).
test.describe('@webkit surfacing after a tap dive gives the plaza back whole', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  for (const how of ['close', 'Escape', 'Back'] as const) {
    test(`@webkit by ${how}`, async ({ page }) => {
      await atPlaza(page);
      const c = await pondCentre(page);
      await page.touchscreen.tap(c.x, c.y);
      await expect(page.locator('html')).toHaveAttribute('data-pond', 'open', READY);
      await expect(page.locator('#pond-heading')).toBeFocused();
      if (how === 'close') {
        const b = (await page.locator('[data-pond-close]').boundingBox())!;
        await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      }
      if (how === 'Escape') await page.keyboard.press('Escape');
      if (how === 'Back') await page.goBack();
      await expect(page.locator('html')).not.toHaveAttribute('data-pond', /.*/, READY);
      await expect(page.locator('html')).toHaveAttribute('data-hub', '', READY);
      await expect(page.locator('[data-hub-bar]')).toHaveAttribute('data-shown', '');
      await expect(page.locator('[data-hub-bar]')).toBeVisible();
      await expect(page.locator('[data-whatsapp-pill]')).toBeVisible();
      // the focus is not left in the hidden panel (nor its bio drawn into the page)
      expect(await page.evaluate(() => !!document.activeElement?.closest('[data-pond-panel]'))).toBe(false);
      await expect(page.locator('.pond-about')).not.toBeInViewport();
      // the next tap on a stall is the plaza's: it opens its story
      const quad = await page.evaluate(() => {
        const q = window.__film!.hub.quads.filter((x) => x.depth > 0).map((x) => ({ i: x.index, x: (x.pts[0] + x.pts[2] + x.pts[4] + x.pts[6]) / 4, y: (x.pts[1] + x.pts[3] + x.pts[5] + x.pts[7]) / 4 }));
        return q.find((p) => p.x > 20 && p.x < innerWidth - 20 && p.y > 80 && p.y < innerHeight - 120) ?? null;
      });
      expect(quad).not.toBeNull();
      await page.touchscreen.tap(quad!.x, quad!.y);
      await expect.poll(() => page.evaluate(() => window.__film!.shop.slug), READY).not.toBeNull();
    });
  }
});

// Task 6d, item 8: the pond's close says what it does, in words, with its own icon (the bar's ↑ is "back to the start").
test('the pond\'s close is labelled in words, not the bar\'s ↑', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await atPlaza(page);
  await dive(page);
  const close = page.locator('[data-pond-close]');
  await expect(close).toBeVisible();
  await expect(close).toHaveText(LOCALES[0].m.film.pond.close);
  const icon = await close.locator('svg').innerHTML();
  const top = await page.locator('[data-hub-top] svg').first().innerHTML();
  expect(icon).not.toBe(top);
  expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('the pond is in the plaza\'s keyboard list: Enter dives, and surfacing gives the focus back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await atPlaza(page);
  const key = page.locator('[data-pond-key]');
  await key.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-pond', 'open', READY);
  await expect(page.locator('#pond-heading')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await state(page)).pond, READY).toBe('');
  await expect(key).toBeFocused();
});

test('a finger on the pond dives too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await atPlaza(page);
  const c = await pondCentre(page);
  await page.evaluate(({ x, y }) => {
    const target = document.elementFromPoint(x, y) ?? document.body;
    for (const type of ['pointerdown', 'pointerup']) target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 5, pointerType: 'touch', button: 0, buttons: type === 'pointerdown' ? 1 : 0, clientX: x, clientY: y }));
  }, c);
  await expect(page.locator('html')).toHaveAttribute('data-pond', 'open', READY);
});

test('axe finds nothing under the water', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  await dive(page);
  await page.waitForTimeout(800);
  const { violations } = await new AxeBuilder({ page }).include('[data-pond-panel]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`))).toEqual([]);
});

test('the pond and the contact carry email, Instagram, LinkedIn and GitHub; the footer, the work and the language switcher', async ({ page }) => {
  await page.goto('/');
  const footer = page.locator('[data-site-footer]');
  const ways = page.locator('#estanque, #hablemos');
  for (const href of ['mailto:', 'instagram.com', 'linkedin.com', 'github.com']) expect(await ways.locator(`a[href*="${href}"]`).count(), href).toBeGreaterThan(0);
  expect(await footer.locator('a[href*="/trabajos/"]').count()).toBeGreaterThan(0);
  await expect(page.locator('#hablemos').getByText('_.jergasus._')).toHaveCount(1);
  // a link that opens a new tab says so (re-review m2), and the footer's switcher has its own name (m3)
  for (const href of ['instagram.com', 'linkedin.com', 'github.com']) await expect(ways.locator(`a[href*="${href}"] .sr-only`).first(), href).toHaveText(/pestaña/);
  const names = await page.locator('nav').evaluateAll((navs) => navs.map((n) => n.getAttribute('aria-label')).filter(Boolean));
  expect(new Set(names).size).toBe(names.length);
  for (const href of ['/ca/', '/en/']) expect(await footer.locator(`a[href^="${href}"]`).count(), href).toBeGreaterThan(0);
});

test('the dive goes under the water: the camera below the surface, the underwater view showing through the panel', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  await dive(page);
  await expect.poll(async () => (await state(page)).t, READY).toBeGreaterThan(0.97);
  const s = await state(page);
  // POND.centre's height is 0: under it
  expect(s.eye[1]).toBeLessThan(-0.5);
  expect(s.maxCalls).toBeLessThan(60);
  // the panel is a veil over the scene, never an opaque ground (the canvas behind it is drawn and shown)
  const ground = await page.locator('[data-pond-panel]').evaluate((e) => getComputedStyle(e).backgroundImage);
  for (const alpha of ground.match(/rgba\([^)]*,\s*([\d.]+)\)/g) ?? []) expect(Number(alpha.match(/([\d.]+)\)$/)![1])).toBeLessThan(0.85);
  expect(ground).not.toMatch(/rgb\(\d+, \d+, \d+\)/);
  await expect(page.locator('[data-film-canvas]')).toHaveCSS('visibility', 'visible');
});

// Review 5f, m4: the fish themselves, not the aim. The lit stall's side of the pond is food: two or three come and
// feed there, the others keep wandering; when nothing calls them they lose interest.
test('the koi gather on the side of the lit stall', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  const tigre = HUB.find((x) => x.slug === 'le-tigre-cakes')!;
  const q = await page.evaluate((i) => window.__film!.hub.quads[i].pts, tigre.index);
  await page.mouse.move((q[0] + q[2] + q[4] + q[6]) / 4, (q[1] + q[3] + q[5] + q[7]) / 4);
  await expect.poll(async () => (await state(page)).school.feeding, READY).toBeGreaterThanOrEqual(2);
  const s = (await state(page)).school;
  expect(s.feeding).toBeLessThanOrEqual(3);
  // the feeders are toward the stall from the pond's centre
  const d = [tigre.x - POND.centre[0], tigre.z - POND.centre[2]];
  expect((s.x * d[0] + s.z * d[1]) / (Math.hypot(s.x, s.z) * Math.hypot(d[0], d[1]) || 1)).toBeGreaterThan(0.8);
  // and they let go once nothing calls them
  await page.mouse.move(5, 450);
  await expect.poll(async () => (await state(page)).school.feeding, READY).toBe(0);
});

test('the panel holds the focus while it is open: Tab and Shift+Tab never leave it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  await dive(page);
  await expect(page.locator('#pond-heading')).toBeFocused();
  const inside = () => page.evaluate(() => !!document.activeElement?.closest('[data-pond-panel]'));
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    expect(await inside(), `Tab ${i}`).toBe(true);
  }
  await page.locator('[data-pond-close]').focus();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await inside(), `Shift+Tab ${i}`).toBe(true);
  }
});

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('no dive: the calm page reads the pond\'s bio and contact in place; its way there is a plain link', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
    const key = page.locator('[data-calm-stalls] a[href="#estanque"]');
    await key.click();
    await expect(page).toHaveURL(/#estanque$/);
    await expect(page.locator('html')).not.toHaveAttribute('data-pond', /.*/);
    const panel = page.locator('[data-pond-panel]');
    await expect(panel).not.toHaveAttribute('role', 'dialog');
    await expect(panel.getByRole('heading', { level: 2, name: 'Jesús García' })).toBeInViewport();
    await expect(panel.locator('form')).toBeVisible();
    await expect(panel.locator('[data-pond-close]')).toBeHidden();
  });
});

// Re-review 1, R1: a scroll straight after the dive click never strands the page (locked beneath, or surfaced).
test('a wheel straight after the dive click: the dive goes on (the page beneath stays put), or it surfaces clean', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  const y = await page.evaluate(() => window.scrollY);
  const c = await pondCentre(page);
  await page.mouse.click(c.x, c.y);
  await page.mouse.wheel(0, 2000);
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(1500);
  const s = await state(page);
  if (s.open) {
    await expect(page.locator('html')).toHaveAttribute('data-pond', 'open', READY);
    expect(await page.evaluate(() => window.scrollY)).toBe(y);
  } else {
    expect(s.pond).toBe('');
    expect(await page.locator('[inert]').count()).toBe(0);
  }
});

// Task 5f, re-review 2 C2: the light drifts on long cycles (the shafts' sway about 48 s, a koi every 17-29 s), so the
// shader clock is held at moments spread over the shafts' whole cycle (the e2e build's `inkCheck.time`), and the
// brightest ground behind each piece of text is measured at each, at three widths.
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 390, height: 844 },
]) {
  test(`the panel's text keeps 7:1 over the live underwater scene at its brightest, the light held at its peaks (${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await atPlaza(page);
    await dive(page);
    await expect.poll(async () => (await state(page)).t, READY).toBeGreaterThan(0.97);
    await page.addStyleTag({ content: '[data-pond-panel] * { visibility: hidden !important; }' });
    const sharp = (await import('sharp')).default;
    const { contrast, parseRgb } = await import('@/features/film/contrast');
    let worst = Infinity;
    let at = '';
    // the panel at its top, then scrolled to its end (the contact's right column under the surface's light: re-review
    // 6a-1, C2)
    for (const scrolled of [false, true]) {
    await page.evaluate((end) => {
      const p = document.querySelector<HTMLElement>('[data-pond-panel]')!;
      p.scrollTop = end ? p.scrollHeight : 0;
    }, scrolled);
    for (let held = 0; held < 48; held += 4) {
      // the text's boxes as they are now (a phone's panel may have reflowed), then the ground behind them
      await page.evaluate((t) => (window.__film!.inkCheck.time = t), held);
      const frames = await page.evaluate(() => window.__film!.frames);
      await expect.poll(() => page.evaluate(() => window.__film!.frames), READY).toBeGreaterThan(frames + 2);
      const boxes = await page.evaluate(() =>
        // the text set straight on the veil (the form's card is its own light ground)
        [...document.querySelectorAll<HTMLElement>('.pond-about__name, .pond-about__bio, .pond-about__building, .pond-about__links a, .film-after__statement, .film-after__statement + p, #hablemos h3, #hablemos h3 ~ p, #hablemos li a')]
          .map((e) => ({ r: e.getBoundingClientRect(), colour: getComputedStyle(e).color }))
          .filter(({ r }) => r.width > 0 && r.bottom > 0 && r.top < window.innerHeight)
          .map(({ r, colour }) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), colour })),
      );
      // (scrolled to its end, a wide panel may show only the form's card: its own light ground, not measured here)
      if (!scrolled) expect(boxes.length).toBeGreaterThan(3);
      const png = await page.screenshot();
      const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (const b of boxes) {
        let bright: number[] = [0, 0, 0];
        let L = -1;
        for (let y = Math.max(0, b.y); y < Math.min(b.y + b.h, info.height); y += 2)
          for (let x = Math.max(0, b.x); x < Math.min(b.x + b.w, info.width); x += 2) {
            const i = (y * info.width + x) * 3;
            const l = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
            if (l > L) [L, bright] = [l, [data[i], data[i + 1], data[i + 2]]];
          }
        const c = contrast(parseRgb(b.colour), bright);
        if (c < worst) [worst, at] = [c, `${held} s${scrolled ? ', scrolled' : ''}`];
      }
    }
    }
    test.info().annotations.push({ type: `pond text contrast (worst, ${viewport.width})`, description: `${worst.toFixed(2)} at t = ${at}` });
    console.log(`pond panel text at ${viewport.width}: worst contrast ${worst.toFixed(2)}:1 (t = ${at})`);
    expect(worst).toBeGreaterThanOrEqual(7);
  });
}

// Re-review 2, D1: a dive closed before it went under never broke the surface: no drops thrown up on the way back,
// and the strike's ring keeps spreading (it never restarts from zero, nor rewinds) until the plaza is back.
test('a dive closed before going under throws no drops, and its ring never restarts', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  const c = await pondCentre(page);
  await page.evaluate(() => {
    const w = window as unknown as { __early: { ripple: number[]; drops: number; peak: number } };
    w.__early = { ripple: [], drops: 0, peak: 0 };
    const t0 = performance.now();
    const tick = () => {
      const p = window.__film!.pond;
      w.__early.peak = Math.max(w.__early.peak, p.clock);
      if (p.clock > 0) w.__early.ripple.push(p.ripple);
      w.__early.drops = Math.max(w.__early.drops, p.bubbles.drops);
      if (performance.now() - t0 < 4000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.click(c.x, c.y);
  await expect.poll(() => page.evaluate(() => window.__film!.pond.clock), READY).toBeGreaterThan(0.4);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await state(page)).pond, READY).toBe('');
  await page.waitForTimeout(600);
  const early = await page.evaluate(() => (window as unknown as { __early: { ripple: number[]; drops: number; peak: number } }).__early);
  expect(early.peak).toBeLessThan(RISE_BREAK);
  expect(early.drops).toBe(0);
  for (let i = 1; i < early.ripple.length; i++) expect(early.ripple[i], `frame ${i}`).toBeGreaterThanOrEqual(early.ripple[i - 1] - 1e-6);
});

// Task 9 (owner: "tirarse de cabeza, y entrar perpendicularmente"): the dive goes in head first. The camera breaks the
// surface looking straight down at it, the impact (Impact.ts) on the view as it does, the bubbles streaming out past
// the lens after it; the content arrives once it is under, within 2 s of the click. The way back breaks the surface
// again, from below, throwing a few drops, and the plaza is back as it was.
test('the dive goes in head first: straight down through the surface, the impact on the view, then the content; and back up through it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  const surface = POND.centre[1];
  // per frame, on the page's own clock: the pond open, the eye's height, how far down it looks, the impact, the bubbles
  await page.evaluate(() => {
    const w = window as unknown as { __dive: { t: number; open: boolean; y: number; down: number; impact: boolean; burst: number; pond: string }[] };
    w.__dive = [];
    const t0 = performance.now();
    let last = -1;
    const tick = () => {
      const f = window.__film!;
      if (f.frames !== last) {
        last = f.frames;
        const [x, y, z, q] = f.view.quaternion;
        // the view's forward (0, 0, -1) turned by the camera's quaternion: its height (-1 straight down)
        const down = 2 * (q * x - y * z);
        w.__dive.push({ t: performance.now() - t0, open: f.pond.open, y: f.eye[1], down, impact: f.pond.impact, burst: f.pond.bubbles.burst, pond: document.documentElement.dataset.pond ?? '' });
      }
      if (performance.now() - t0 < 7000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await dive(page);
  await expect.poll(async () => (await state(page)).t, READY).toBeGreaterThan(0.99);
  await page.waitForTimeout(300);
  type F = { t: number; open: boolean; y: number; down: number; impact: boolean; burst: number; pond: string };
  const d = await page.evaluate(() => (window as unknown as { __dive: F[] }).__dive);
  const click = d.find((f) => f.open)!.t;
  const under = d.findIndex((f) => f.y < surface);
  expect(under).toBeGreaterThan(0);
  // head first: looking straight down as it breaks the surface (the forward's height -1, within 8°)
  expect(d[under].down).toBeLessThan(-Math.cos((8 * Math.PI) / 180));
  expect(d[under - 1].down).toBeLessThan(-Math.cos((8 * Math.PI) / 180));
  // the impact on the view around the crossing, the bubbles streaming out after it
  expect(d.filter((f) => f.impact).length).toBeGreaterThan(2);
  expect(d[under].impact || d[under - 1].impact).toBe(true);
  expect(d.slice(under).some((f) => f.burst > 0.3)).toBe(true);
  // the content once under, within 2 s of the click (2.3 s here: the e2e machine's frames are coarse)
  const open = d.find((f) => f.pond === 'open')!.t;
  expect(open).toBeGreaterThan(d[under].t);
  expect(open - click).toBeLessThan(2300);
  // settled: level again, the impact gone
  expect(Math.abs(d[d.length - 1].down)).toBeLessThan(0.35);
  expect(await page.evaluate(() => window.__film!.pond.impact)).toBe(false);
  // and back up: through the surface from below (the impact again), a few drops thrown up, the plaza back
  await page.evaluate((surf) => {
    const w = window as unknown as { __rise: { impact: boolean; drops: boolean; up: number } };
    w.__rise = { impact: false, drops: false, up: -2 };
    const t0 = performance.now();
    const tick = () => {
      const f = window.__film!;
      if (f.pond.impact) w.__rise.impact = true;
      if (f.pond.bubbles.drops > 0) w.__rise.drops = true;
      const [x, y, z, q] = f.view.quaternion;
      if (f.eye[1] < surf && f.pond.clock > 0) w.__rise.up = Math.max(w.__rise.up, 2 * (q * x - y * z));
      if (performance.now() - t0 < 3000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, surface);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await state(page)).pond, READY).toBe('');
  await page.waitForTimeout(400);
  const rise = await page.evaluate(() => (window as unknown as { __rise: { impact: boolean; drops: boolean; up: number } }).__rise);
  expect(rise.impact).toBe(true);
  expect(rise.drops).toBe(true);
  // swimming up, it looked up through the water
  expect(rise.up).toBeGreaterThan(0.3);
  expect(await page.evaluate(() => window.__film!.pond.impact)).toBe(false);
});

// Task 9 fix round 1 ("interruptible at any moment"): closed at a chosen moment of the dive, on the scene's own fixed
// clock (`__filmStep`), the close fired from inside a frame as the dive's clock reaches it; every drawn scene frame
// sampled from the dive's state hooks.
type Frame = { clock: number; y: number; impact: boolean; impactT: number; under: number; open: boolean };
async function closeAt(page: Page, at: number): Promise<Frame[]> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await atPlaza(page);
  await page.evaluate((target) => {
    window.__filmStep = 1 / 60;
    const w = window as unknown as { __frames: Frame[] };
    w.__frames = [];
    let last = -1;
    let closed = false;
    const tick = () => {
      const f = window.__film!;
      if (f.frames !== last) {
        last = f.frames;
        const p = f.pond;
        if (p.open || p.clock > 0) w.__frames.push({ clock: p.clock, y: f.eye[1], impact: p.impact, impactT: p.impactT, under: p.under, open: p.open });
        if (!closed && p.open && p.clock >= target) {
          closed = true;
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, at);
  const c = await pondCentre(page);
  await page.mouse.click(c.x, c.y);
  await expect.poll(async () => (await state(page)).pond, READY).toBe('');
  await page.waitForTimeout(300);
  return page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames);
}

test('closed just before the surface, the dive is called off above the water: no underwater frame, nothing of the crossing', async ({ page }) => {
  const frames = await closeAt(page, 1.0);
  const surface = POND.centre[1];
  expect(frames.length).toBeGreaterThan(30);
  // it was closed before the point of no return (1.08 s), and it turned back
  expect(Math.max(...frames.map((f) => f.clock))).toBeLessThan(1.12);
  for (const f of frames) {
    expect(f.y, `clock ${f.clock.toFixed(3)}`).toBeGreaterThan(surface + 0.3);
    expect(f.impact).toBe(false);
    expect(f.under).toBe(0);
  }
});

test('closed just after the impact, the entry completes and swims up: no visible cut', async ({ page }) => {
  const frames = await closeAt(page, 1.25);
  const surface = POND.centre[1];
  // it went in, and came back up through the surface
  expect(frames.some((f) => f.y < surface - 0.3)).toBe(true);
  expect(frames[frames.length - 1].y).toBeGreaterThan(surface);
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1], b = frames[i];
    // the underwater shading eases (at most 1/0.08 s per second: 0.21 a frame at 60 Hz), never a cut
    expect(Math.abs(b.under - a.under), `clock ${b.clock.toFixed(3)}`).toBeLessThanOrEqual(1 / 0.08 / 60 + 1e-6);
    // an impact on the view never vanishes part way: it ends only past its span
    if (a.impact && !b.impact) expect(a.impactT, `clock ${b.clock.toFixed(3)}`).toBeGreaterThan(0.4);
    // and the camera never jumps (a frame of the fastest designed move at most)
    expect(Math.abs(b.y - a.y)).toBeLessThan(2);
  }
  // both crossings showed their impact: going in, and coming up from below
  const starts = frames.filter((f, i) => f.impact && (i === 0 || !frames[i - 1].impact)).length;
  expect(starts).toBe(2);
});
