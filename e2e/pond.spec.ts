import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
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
  page.evaluate(() => ({ open: window.__film!.pond.open, t: window.__film!.pond.t, pond: document.documentElement.dataset.pond ?? '', pan: { ...window.__film!.hub.target }, calls: window.__film!.drawCalls, maxCalls: window.__film!.maxDrawCalls }));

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

test('the footer: email, Instagram, LinkedIn, GitHub, the work and the language switcher', async ({ page }) => {
  await page.goto('/');
  const footer = page.locator('[data-site-footer]');
  for (const href of ['mailto:', 'instagram.com', 'linkedin.com', 'github.com', '/trabajos/']) expect(await footer.locator(`a[href*="${href}"]`).count(), href).toBeGreaterThan(0);
  await expect(footer.getByText('_.jergasus._')).toHaveCount(1);
  for (const href of ['/ca/', '/en/']) expect(await footer.locator(`a[href^="${href}"]`).count(), href).toBeGreaterThan(0);
});
