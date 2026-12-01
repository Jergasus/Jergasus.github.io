import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import type { CaseSlug } from '@/content/showcase';
import { CAMERA_RIG, lensFov, type Layout } from '@/features/stage/director';
import { inspectPose } from '@/features/stage/inspect';
import { expect, test } from './fixtures';

// Inspect a case on the shop window (spec §8.2). A click or a tap on the
// window, while a client's site plays in it, flies the camera in and opens a
// native modal dialog with the crisp clip; Esc, Volver, the backdrop and Back
// close it. Each case card has a "Ver de cerca" button for the same flow.

test.describe.configure({ timeout: 120_000 });
const READY = { timeout: 60_000 };

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
const inspecting = (page: Page) => page.evaluate(() => window.__stage?.inspect ?? null);
const hovered = (page: Page) => page.evaluate(() => window.__stage?.hovered ?? null);
const scrollLocked = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).overflow === 'hidden');

/** How far the live camera is from the fixed rig's sphere (it may lean a little with the pointer), m. */
async function offRig(page: Page) {
  const c = await page.evaluate(() => window.__stage!.camera);
  const [x, y, z] = CAMERA_RIG.target;
  return Math.abs(Math.hypot(c.x - x, c.y - y, c.z - z) - CAMERA_RIG.distance);
}

/** Where the window's centre is on screen right now (projected by the scene every frame, E2E build only). */
async function windowSpot(page: Page) {
  const spot = await page.evaluate(() => ({ ...window.__stage!.windowSpot }));
  expect(spot.visible, 'the window is on screen').toBe(true);
  return spot;
}

/** Centres a case's section and waits until its site plays (or shows its poster) fully dressed in the window. */
async function settleAt(page: Page, id: CaseSlug) {
  await page.goto(`/#${id}`);
  await waitReady(page);
  await page.evaluate((section) => {
    const r = document.getElementById(section)!.getBoundingClientRect();
    window.scrollTo({ top: r.top + window.scrollY + r.height * 0.4 - window.innerHeight / 2, behavior: 'instant' });
  }, id);
  await expect
    .poll(() => page.evaluate(() => ({ screen: window.__stage!.frame.screen, mix: window.__stage!.frame.dressingMix })), READY)
    .toEqual({ screen: id, mix: 0 });
  // The rail has settled: two reads of the spot agree.
  await expect
    .poll(async () => {
      const a = await page.evaluate(() => ({ ...window.__stage!.windowSpot }));
      await page.waitForTimeout(150);
      const b = await page.evaluate(() => ({ ...window.__stage!.windowSpot }));
      return Math.hypot(a.x - b.x, a.y - b.y);
    }, READY)
    .toBeLessThan(0.5);
}

/** The camera's goal for a case, for the current view. */
async function goal(page: Page, id: CaseSlug) {
  const { width, height } = page.viewportSize()!;
  const layout: Layout = width >= 1024 ? 'desktop' : 'mobile';
  return inspectPose(id, layout, { aspect: width / height, fov: lensFov(width, height, layout) }).position;
}

async function distanceTo(page: Page, at: [number, number, number]) {
  const c = await page.evaluate(() => window.__stage!.camera);
  return Math.hypot(c.x - at[0], c.y - at[1], c.z - at[2]);
}

test.describe('desktop, 1440', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('hovering the window turns the cursor into a pointer; the card does not', async ({ page }) => {
    await settleAt(page, 'le-tigre-cakes');
    const spot = await windowSpot(page);
    await page.mouse.move(spot.x, spot.y);
    await expect.poll(() => hovered(page), READY).toBe('le-tigre-cakes');
    await expect(page.locator('html')).toHaveClass(/\bstage-hover\b/);
    await expect(page.locator('html')).toHaveCSS('cursor', 'pointer');

    const card = page.locator('#le-tigre-cakes [data-card]');
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => hovered(page), READY).toBeNull();
    await expect(page.locator('html')).not.toHaveClass(/\bstage-hover\b/);
  });

  test('clicking the Le Tigre window flies in and opens the dialog; Esc closes it', async ({ page }) => {
    await settleAt(page, 'le-tigre-cakes');
    const scrollBefore = await page.evaluate(() => window.scrollY);
    const spot = await windowSpot(page);
    await page.mouse.click(spot.x, spot.y);

    await expect.poll(() => inspecting(page)).toBe('le-tigre-cakes');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible(READY);
    await expect(dialog).toContainText('Le Tigre');
    await expect(page).toHaveURL(/\?inspect=le-tigre-cakes#le-tigre-cakes$/);
    expect(await scrollLocked(page)).toBe(true);

    // The camera ended in front of the window.
    expect(await distanceTo(page, await goal(page, 'le-tigre-cakes'))).toBeLessThan(0.05);

    // The page under the dialog does not scroll.
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect.poll(() => inspecting(page)).toBeNull();
    await expect(page).toHaveURL(/\/#le-tigre-cakes$/);
    expect(await scrollLocked(page)).toBe(false);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
    // The first frame after the dialog draws on its own and the camera flies back to the rig.
    await expect.poll(() => offRig(page), READY).toBeLessThan(0.01);
  });

  test('clicking the Toboganes window opens Los 3 Toboganes, with its live site and its case link', async ({ page }) => {
    await settleAt(page, 'los-3-toboganes');
    const spot = await windowSpot(page);
    await page.mouse.click(spot.x, spot.y);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible(READY);
    expect(await inspecting(page)).toBe('los-3-toboganes');
    await expect(dialog.getByRole('link', { name: /Visitar la web/ })).toHaveAttribute('href', 'https://los-3-toboganes.vercel.app');
    await expect(dialog.getByRole('link', { name: /Leer el caso/ })).toHaveAttribute('href', '/work/los-3-toboganes/');
  });

  // Review Focus 5: half way through the Le Tigre → Toboganes cross-fade the window opens nothing.
  test('a click on the window mid dressing transition opens nothing', async ({ page }) => {
    await settleAt(page, 'le-tigre-cakes');
    // 87.5% through Le Tigre: the hand-over to Toboganes is half done.
    await page.evaluate(() => {
      const r = document.getElementById('le-tigre-cakes')!.getBoundingClientRect();
      window.scrollTo({ top: r.top + window.scrollY + r.height * 0.875 - window.innerHeight / 2, behavior: 'instant' });
    });
    await expect
      .poll(async () => {
        const mix = await page.evaluate(() => window.__stage!.frame.dressingMix);
        return mix > 0.3 && mix < 0.7;
      }, READY)
      .toBe(true);
    const spot = await windowSpot(page);
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.click(spot.x, spot.y);
    await page.waitForTimeout(400);
    expect(await inspecting(page)).toBeNull();
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await hovered(page)).toBeNull();
  });

  test('a drag across the window is not a click', async ({ page }) => {
    await settleAt(page, 'le-tigre-cakes');
    const spot = await windowSpot(page);
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down();
    await page.mouse.move(spot.x + 40, spot.y + 10, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    expect(await inspecting(page)).toBeNull();
  });
});

test.describe('phone, 390 with touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a tap on the window opens the inspect and Back closes it', async ({ page }) => {
    await settleAt(page, 'le-tigre-cakes');
    const spot = await windowSpot(page);
    await page.touchscreen.tap(spot.x, spot.y);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible(READY);
    expect(await inspecting(page)).toBe('le-tigre-cakes');
    expect(await distanceTo(page, await goal(page, 'le-tigre-cakes'))).toBeLessThan(0.05);
    // No hover on touch.
    expect(await hovered(page)).toBeNull();

    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect.poll(() => inspecting(page)).toBeNull();
    await expect(page).toHaveURL(/\/#le-tigre-cakes$/);
    expect(await scrollLocked(page)).toBe(false);
    await expect.poll(() => offRig(page), READY).toBeLessThan(0.01);
  });
});

test.describe('keyboard', () => {
  test('"Ver de cerca" opens the dialog with focus inside; Esc returns focus to the button', async ({ page }) => {
    await settleAt(page, 'le-tigre-cakes');
    const button = page.locator('#le-tigre-cakes').getByRole('button', { name: /Ver de cerca/ });
    await button.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible(READY);
    // The live stage flew the camera to the window first.
    expect(await distanceTo(page, await goal(page, 'le-tigre-cakes'))).toBeLessThan(0.05);
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('dialog')))).toBe(true);
    await expect(dialog.getByRole('link', { name: /Visitar la web/ })).toHaveAttribute('href', 'https://le-tigre-cakes.vercel.app');
    await expect(dialog.getByRole('link', { name: /Leer el caso/ })).toHaveAttribute('href', '/work/le-tigre-cakes/');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('Volver closes it too', async ({ page }) => {
    await settleAt(page, 'los-3-toboganes');
    const button = page.locator('#los-3-toboganes').getByRole('button', { name: /Ver de cerca/ });
    await button.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible(READY);
    await dialog.getByRole('button', { name: /Volver/ }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/#los-3-toboganes$/);
    await expect(button).toBeFocused();
  });

  test('both case cards have the button', async ({ page }) => {
    await page.goto('/');
    for (const id of ['le-tigre-cakes', 'los-3-toboganes']) {
      await expect(page.locator(`#${id}`).getByRole('button', { name: /Ver de cerca/ })).toHaveCount(1);
    }
    await expect(page.getByRole('button', { name: /Ver de cerca/ })).toHaveCount(2);
  });
});

test('a direct load with ?inspect= opens nothing and cleans the URL', async ({ page }) => {
  await page.goto('/?inspect=le-tigre-cakes#le-tigre-cakes');
  await expect(page).toHaveURL(/\/#le-tigre-cakes$/);
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test.describe('static tier (reduced motion)', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the button opens the dialog at once, with a poster and no canvas', async ({ page }) => {
    await page.goto('/#le-tigre-cakes');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
    await page.locator('#le-tigre-cakes').getByRole('button', { name: /Ver de cerca/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('video')).toHaveAttribute('poster', '/stage/screens/le-tigre-cakes.webp');
    await expect(page.locator('canvas')).toHaveCount(0);
  });

  test('a click on the backdrop closes it', async ({ page }) => {
    await page.goto('/#le-tigre-cakes');
    await page.locator('#le-tigre-cakes').getByRole('button', { name: /Ver de cerca/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.mouse.click(8, 8);
    await expect(dialog).toBeHidden();
  });

  test('the open dialog has no axe violations', async ({ page }) => {
    await page.goto('/#le-tigre-cakes');
    await page.locator('#le-tigre-cakes').getByRole('button', { name: /Ver de cerca/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const { violations } = await new AxeBuilder({ page })
      .include('dialog')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`))).toEqual([]);
  });

  test('closing twice in a hurry goes Back only once: the visitor stays on the site', async ({ page }) => {
    // A previous entry to fall back to, as a visitor arriving from a search would have.
    await page.goto('about:blank');
    await page.goto('/#le-tigre-cakes');
    const button = page.locator('#le-tigre-cakes').getByRole('button', { name: /Ver de cerca/ });
    const dialog = page.getByRole('dialog');
    const onSite = async () => {
      await page.waitForTimeout(800);
      const { pathname, hash, search } = await page.evaluate(() => ({ ...location }));
      expect(pathname).toBe('/');
      expect(hash).toBe('#le-tigre-cakes');
      expect(search).toBe('');
      await expect(dialog).toBeHidden();
    };

    await button.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await onSite();

    await button.click();
    await expect(dialog).toBeVisible();
    // Two clicks in the same task, before Back's popstate can arrive.
    await dialog.getByRole('button', { name: /Volver/ }).evaluate((volver: HTMLElement) => {
      volver.click();
      volver.click();
    });
    await onSite();
  });

  test('following "Leer el caso" and coming back lands at the case, not the top', async ({ page }) => {
    await page.goto('/#le-tigre-cakes');
    const section = page.locator('#le-tigre-cakes');
    await section.getByRole('button', { name: /Ver de cerca/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('link', { name: /Leer el caso/ }).click();
    await expect(page).toHaveURL(/\/work\/le-tigre-cakes\/$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/#le-tigre-cakes$/);
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    const { y: top, height } = (await section.boundingBox())!;
    const viewport = page.viewportSize()!;
    // The case's section still holds the middle of the view.
    expect(top).toBeLessThan(viewport.height / 2);
    expect(top + height).toBeGreaterThan(viewport.height / 2);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
  });

  test('Forward onto a closed inspect opens nothing and loses the parameter', async ({ page }) => {
    await page.goto('/#le-tigre-cakes');
    await page.locator('#le-tigre-cakes').getByRole('button', { name: /Ver de cerca/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.goForward();
    await expect(page).toHaveURL(/\/#le-tigre-cakes$/);
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('the cards and the dock fade away behind the open dialog', async ({ page }) => {
    await page.goto('/#le-tigre-cakes');
    await page.locator('#le-tigre-cakes').getByRole('button', { name: /Ver de cerca/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.locator('#le-tigre-cakes [data-card]')).toHaveCSS('opacity', '0');
    await expect(page.locator('[data-dock]')).toHaveCSS('opacity', '0');
    await page.keyboard.press('Escape');
    await expect(page.locator('#le-tigre-cakes [data-card]')).toHaveCSS('opacity', '1');
  });

  test('English: the button and the dialog are localized', async ({ page }) => {
    await page.goto('/en/#le-tigre-cakes');
    await page.locator('#le-tigre-cakes').getByRole('button', { name: /Take a closer look/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: /Back/ })).toBeVisible();
    await expect(dialog.getByRole('link', { name: /Read the case study/ })).toHaveAttribute('href', '/en/work/le-tigre-cakes/');
  });
});
