/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

// @ts-nocheck is deliberate: this spec still targets the removed stalls and is
// rewritten for the shop window in Task 7. Until then it is skipped as a whole.
type StallId = string;
const inspectPose = (...args: unknown[]): { position: [number, number, number] } => {
  void args;
  throw new Error('inspectPose was removed with the street; Task 7 re-targets inspect');
};
const CAMERA_STOPS: never[] = [];
const poseAt = (...args: unknown[]): { position: [number, number, number] } => {
  void args;
  throw new Error('CAMERA_STOPS was removed with the street; Task 7 re-targets inspect');
};

// Task 9b: inspect a stall (spec §8.3b). Hover leans toward a stall and lights
// it; a click or a tap flies the camera into its counter screen and opens a
// native modal dialog with the clip; Esc, Volver, the backdrop and Back close
// it. Every project card has a "Ver de cerca" button for the same flow.

test.describe.configure({ timeout: 90_000 });
const READY = { timeout: 60_000 };

const waitReady = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-stage', 'ready', READY);
const inspecting = (page: Page) => page.evaluate(() => window.__stage?.inspect ?? null);
const hovered = (page: Page) => page.evaluate(() => window.__stage?.hovered ?? null);

/** How far the live camera is from the rail pose for the current scroll (m). */
async function offRail(page: Page) {
  const { t, camera } = await page.evaluate(() => ({ t: window.__stage!.t, camera: window.__stage!.camera }));
  const [x, y, z] = poseAt(t, CAMERA_STOPS).position;
  return Math.hypot(camera.x - x, camera.y - y, camera.z - z);
}

/** Where a stall's screen centre is on screen right now (projected by the scene every frame). */
async function screenSpot(page: Page, id: StallId) {
  const spot = await page.evaluate((stall) => ({ ...window.__stage!.screenSpots[stall] }), id);
  expect(spot.visible, `${id} screen on screen`).toBe(true);
  return spot;
}

/** Lands on a stall's stop and waits for the camera to settle there. */
async function settleAt(page: Page, id: StallId) {
  await page.goto(`/#${id}`);
  await waitReady(page);
  await expect.poll(() => page.evaluate(() => window.__stage!.nearStall), READY).toBe(id);
  await expect.poll(() => offRail(page), READY).toBeLessThan(0.05);
}

const scrollLocked = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).overflow === 'hidden');

// re-enabled in Task 7 (inspect on the shop window)
test.describe.skip('desktop, 1440', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('hovering a stall names it and turns the cursor into a pointer; a card does not', async ({ page }) => {
    await settleAt(page, 'questday');
    const spot = await screenSpot(page, 'questday');
    await page.mouse.move(spot.x, spot.y);
    await expect.poll(() => hovered(page), READY).toBe('questday');
    await expect(page.locator('html')).toHaveClass(/\bstreet-hover\b/);
    await expect(page.locator('[data-stall-label="questday"]')).toBeVisible();

    const card = page.locator('#questday [data-card]');
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => hovered(page), READY).toBeNull();
    await expect(page.locator('html')).not.toHaveClass(/\bstreet-hover\b/);
  });

  test('clicking the questday screen flies into it and opens the dialog; Esc closes it', async ({ page }) => {
    await settleAt(page, 'questday');
    const scrollBefore = await page.evaluate(() => window.scrollY);
    const spot = await screenSpot(page, 'questday');
    await page.mouse.move(spot.x, spot.y);
    await expect.poll(() => hovered(page), READY).toBe('questday');
    await page.mouse.click(spot.x, spot.y);

    await expect.poll(() => inspecting(page)).toBe('questday');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible(READY);
    await expect(dialog).toContainText('QuestDay');
    await expect(page).toHaveURL(/\?inspect=questday#questday$/);
    expect(await scrollLocked(page)).toBe(true);

    // The camera ends in front of the screen.
    const goal = inspectPose('questday', { aspect: 1440 / 900, fov: 50 }).position;
    await expect
      .poll(async () => {
        const c = await page.evaluate(() => window.__stage!.camera);
        return Math.hypot(c.x - goal[0], c.y - goal[1], c.z - goal[2]);
      }, READY)
      .toBeLessThan(0.1);

    // The page under the dialog does not scroll.
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect.poll(() => inspecting(page)).toBeNull();
    await expect(page).toHaveURL(/\/#questday$/);
    expect(await scrollLocked(page)).toBe(false);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
    // Back on the rail.
    await expect.poll(() => offRail(page), READY).toBeLessThan(0.05);
  });

  test('a click on a stall without a screen walks to its section instead', async ({ page }) => {
    // From 四 the empty stall stands further down on the right, clear of the card on the left.
    await settleAt(page, 'rally-voley');
    const spot = await screenSpot(page, 'tu-negocio');
    await page.mouse.click(spot.x + 60, spot.y);
    await expect.poll(() => page.evaluate(() => window.__stage!.nearStall), READY).toBe('tu-negocio');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await inspecting(page)).toBeNull();
  });

  test('a drag across a stall is not a click', async ({ page }) => {
    await settleAt(page, 'questday');
    const spot = await screenSpot(page, 'questday');
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down();
    await page.mouse.move(spot.x + 40, spot.y + 10, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    expect(await inspecting(page)).toBeNull();
  });
});

test.describe.skip('phone, 375 with touch', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('a tap opens the inspect and Back closes it', async ({ page }) => {
    await settleAt(page, 'questday');
    const spot = await screenSpot(page, 'questday');
    await page.touchscreen.tap(spot.x, spot.y);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible(READY);
    expect(await inspecting(page)).toBe('questday');
    // No hover on touch.
    expect(await hovered(page)).toBeNull();

    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect.poll(() => inspecting(page)).toBeNull();
    await expect(page).toHaveURL(/\/#questday$/);
    expect(await scrollLocked(page)).toBe(false);
  });
});

test.describe.skip('keyboard', () => {
  test('"Ver de cerca" opens the dialog with focus inside; Esc returns focus to the button', async ({ page }) => {
    await settleAt(page, 'sakurai');
    const button = page.locator('#sakurai').getByRole('button', { name: /Ver de cerca/ });
    await button.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible(READY);
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('dialog')))).toBe(true);
    await expect(dialog.getByRole('link', { name: /Visitar la web/ })).toHaveAttribute('href', 'https://www.getsakurai.com');
    await expect(dialog.getByRole('link', { name: /Leer el caso/ })).toHaveAttribute('href', '/work/sakurai/');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('Volver closes it too', async ({ page }) => {
    await settleAt(page, 'questday');
    const button = page.locator('#questday').getByRole('button', { name: /Ver de cerca/ });
    await button.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible(READY);
    await dialog.getByRole('button', { name: /Volver/ }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/#questday$/);
    await expect(button).toBeFocused();
  });

  test('only the four project stalls with media have the button', async ({ page }) => {
    await page.goto('/');
    for (const id of ['le-tigre-cakes', 'questday', 'sakurai', 'rally-voley']) {
      await expect(page.locator(`#${id}`).getByRole('button', { name: /Ver de cerca/ })).toHaveCount(1);
    }
    for (const id of ['yokaido', 'tu-negocio']) {
      await expect(page.locator(`#${id}`).getByRole('button', { name: /Ver de cerca/ })).toHaveCount(0);
    }
  });
});

test.skip('a direct load with ?inspect= opens nothing and cleans the URL', async ({ page }) => {
  await page.goto('/?inspect=questday#questday');
  await expect(page).toHaveURL(/\/#questday$/);
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test.describe.skip('static tier (reduced motion)', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the button opens the dialog at once, with a poster and no canvas', async ({ page }) => {
    await page.goto('/#questday');
    await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
    await page.locator('#questday').getByRole('button', { name: /Ver de cerca/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('video')).toHaveAttribute('poster', '/stage/screens/questday.webp');
    await expect(page.locator('canvas')).toHaveCount(0);
  });

  test('Rally Voley shows its still, and has no live link', async ({ page }) => {
    await page.goto('/#rally-voley');
    await page.locator('#rally-voley').getByRole('button', { name: /Ver de cerca/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('img')).toHaveAttribute('src', '/stage/screens/rally-voley.webp');
    await expect(dialog.getByRole('link', { name: /Visitar la web/ })).toHaveCount(0);
    await expect(dialog.getByRole('link', { name: /Leer el caso/ })).toHaveAttribute('href', '/work/rally-voley/');
  });

  test('a click on the backdrop closes it', async ({ page }) => {
    await page.goto('/#questday');
    await page.locator('#questday').getByRole('button', { name: /Ver de cerca/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.mouse.click(8, 8);
    await expect(dialog).toBeHidden();
  });

  test('the open dialog has no axe violations', async ({ page }) => {
    await page.goto('/#questday');
    await page.locator('#questday').getByRole('button', { name: /Ver de cerca/ }).click();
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
    await page.goto('/#questday');
    const button = page.locator('#questday').getByRole('button', { name: /Ver de cerca/ });
    const dialog = page.getByRole('dialog');
    const onSite = async () => {
      await page.waitForTimeout(800);
      const { pathname, hash, search } = await page.evaluate(() => ({ ...location }));
      expect(pathname).toBe('/');
      expect(hash).toBe('#questday');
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

  test('following "Leer el caso" and coming back lands at the stall, not the top', async ({ page }) => {
    await page.goto('/#questday');
    const section = page.locator('#questday');
    await section.getByRole('button', { name: /Ver de cerca/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('link', { name: /Leer el caso/ }).click();
    await expect(page).toHaveURL(/\/work\/questday\/$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/#questday$/);
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    const { y: top, height } = (await section.boundingBox())!;
    const viewport = page.viewportSize()!;
    // The stall's section still holds the middle of the view.
    expect(top).toBeLessThan(viewport.height / 2);
    expect(top + height).toBeGreaterThan(viewport.height / 2);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflow)).not.toBe('hidden');
  });

  test('Forward onto a closed inspect opens nothing and loses the parameter', async ({ page }) => {
    await page.goto('/#questday');
    await page.locator('#questday').getByRole('button', { name: /Ver de cerca/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.goForward();
    await expect(page).toHaveURL(/\/#questday$/);
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('the cards and the dock fade away behind the open dialog', async ({ page }) => {
    await page.goto('/#questday');
    await page.locator('#questday').getByRole('button', { name: /Ver de cerca/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.locator('#questday [data-card]')).toHaveCSS('opacity', '0');
    await expect(page.locator('[data-dock]')).toHaveCSS('opacity', '0');
    await page.keyboard.press('Escape');
    await expect(page.locator('#questday [data-card]')).toHaveCSS('opacity', '1');
  });

  test('English: the button and the dialog are localized', async ({ page }) => {
    await page.goto('/en/#questday');
    await page.locator('#questday').getByRole('button', { name: /Take a closer look/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: /Back/ })).toBeVisible();
    await expect(dialog.getByRole('link', { name: /Read the case study/ })).toHaveAttribute('href', '/en/work/questday/');
  });
});
