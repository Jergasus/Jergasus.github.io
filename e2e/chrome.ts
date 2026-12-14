import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures';

/*
 * The plaza's chrome (its bar, the WhatsApp pill) stays in the render tree while the film plays, faded to opacity 0
 * when hidden (Task 6c fix round 1, I5). Hidden must still mean hidden to everyone: not seen, not focusable, not in
 * the accessibility tree, not clickable; shown, all of them. (The accessibility tree is read through CDP: Chromium.)
 */
export async function axIgnored(page: Page, el: Locator): Promise<boolean> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await el.evaluate((e) => e.setAttribute('data-ax-probe', ''));
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-ax-probe]' });
    const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    return nodes.length === 0 || nodes[0].ignored === true;
  } finally {
    await el.evaluate((e) => e.removeAttribute('data-ax-probe'));
    await cdp.detach();
  }
}

/** Whether a focus() takes, the element is the hit target at its centre, and its ancestors' opacity. */
const probe = (el: Locator) =>
  el.evaluate((e) => {
    const was = document.activeElement;
    (e as HTMLElement).focus({ preventScroll: true });
    const focusable = document.activeElement === e;
    (was as HTMLElement | null)?.focus?.({ preventScroll: true });
    const r = e.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    let opacity = 1;
    for (let n: Element | null = e; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
    return { focusable, hit: !!hit && (hit === e || e.contains(hit)), opacity };
  });

export async function expectChromeHidden(page: Page, link: Locator, what: string) {
  // (it fades out over ~100 ms as the camera leaves the plaza's rest: Task 8, point 5)
  await expect.poll(async () => (await probe(link)).opacity, { timeout: 5000 }).toBeLessThanOrEqual(0.002);
  const p = await probe(link);
  // (unseen: at most chrome.ts CHROME_UNSEEN, under half a level of 255)
  expect(p.opacity, `${what}: unseen`).toBeLessThanOrEqual(0.002);
  expect(p.focusable, `${what}: not focusable`).toBe(false);
  expect(p.hit, `${what}: not clickable`).toBe(false);
  expect(await axIgnored(page, link), `${what}: not in the accessibility tree`).toBe(true);
}

export async function expectChromeShown(page: Page, link: Locator, what: string) {
  await expect.poll(async () => (await probe(link)).opacity, { timeout: 5000 }).toBe(1);
  const p = await probe(link);
  expect(p.focusable, `${what}: focusable`).toBe(true);
  expect(p.hit, `${what}: clickable`).toBe(true);
  expect(await axIgnored(page, link), `${what}: in the accessibility tree`).toBe(false);
}
