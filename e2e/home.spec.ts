import { contact } from '@/content/contact';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';

// What the film home keeps around the film (spec §6 "Footer"): the WhatsApp
// pill, the contact form and its direct channels, the footer, and keyboard
// access. The film itself is covered by film.spec.ts. Reduced motion, so the
// page is the plain document.
const readJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
const status: { currentlyBuilding: Record<'es' | 'ca' | 'en', string> } = readJson('content/status.json');

test.use({ reducedMotion: 'reduce' });

const LOCALES = [
  { locale: 'es', prefix: '' },
  { locale: 'ca', prefix: '/ca' },
  { locale: 'en', prefix: '/en' },
] as const;

for (const { locale, prefix } of LOCALES) {
  test(`${locale}: the WhatsApp pill stays in view down to the footer`, async ({ page }) => {
    await page.goto(`${prefix}/`);
    const pill = page.locator('[data-whatsapp-pill]');
    await expect(pill).toHaveAttribute('href', /^https:\/\/wa\.me\/34633732440\?text=/);
    await expect(pill).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('footer')).toBeInViewport();
    await expect(pill).toBeInViewport();
  });

  test(`${locale}: after the film, the form and WhatsApp, email and Instagram directly`, async ({ page }) => {
    await page.goto(`${prefix}/`);
    const block = page.locator('#hablemos');
    await expect(block.locator('[data-contact-form-slot]')).toHaveCount(1);
    await expect(block.locator('a[href^="https://wa.me/34633732440?text="]').first()).toBeVisible();
    await expect(block.locator(`a[href="mailto:${contact.email}"]`)).toHaveCount(1);
    await expect(block.locator(`a[href="${contact.instagram}"]`)).toContainText(contact.instagramHandle);
  });

  test(`${locale}: the pond's block carries the bio, every channel and what is being built; the footer, his name and the way on`, async ({ page }) => {
    await page.goto(`${prefix}/`);
    const about = page.locator('#estanque');
    await expect(about.locator(`a[href="${contact.github}"]`)).toHaveCount(1);
    await expect(about.locator(`a[href="${contact.linkedin}"]`)).toHaveCount(1);
    await expect(about).toContainText(status.currentlyBuilding[locale]);
    const block = page.locator('#hablemos');
    await expect(block.locator(`a[href="mailto:${contact.email}"]`)).toContainText(contact.email);
    await expect(block.locator(`a[href="${contact.instagram}"]`)).toContainText(contact.instagramHandle);
    const footer = page.locator('footer');
    await expect(footer).toContainText('Jesús García');
    await expect(footer.locator('a[href="#inicio"]')).toHaveCount(1);
    // never twice on the page: one bio, one of each channel's links outside the form and the plaza's bar
    await expect(page.locator('footer a[href^="mailto:"], footer a[href*="github.com"]')).toHaveCount(0);
  });
}

// Review Focus 5: a keyboard-only visitor jumps with the footer's link back to
// the start of the film and lands on its heading, so the next Tab continues from there.
for (const viewport of [
  { width: 375, height: 812 },
  { width: 1440, height: 900 },
]) {
  test(`keyboard: the footer link back to the start focuses the first heading (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const target = page.locator('footer a[href="#inicio"]');
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab');
      if (await target.evaluate((link) => link === document.activeElement)) break;
    }
    await expect(target).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#inicio$/);
    await expect(page.locator('#inicio h1')).toBeFocused();
  });
}

test('a deep link to a beat focuses its heading on load', async ({ page }) => {
  await page.goto('/#subida');
  await expect(page.locator('#subida h2')).toBeFocused();
});

// WCAG 2.2 SC 2.4.11 (Focus Not Obscured): a focused control is never hidden behind the fixed pill.
test.describe('focus stays clear of the dock at 375x812', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  const targets = {
    'a contact link': '#hablemos a[href^="mailto:"] >> nth=-1',
    'the last footer link': 'footer a >> nth=-1',
  };

  for (const [name, selector] of Object.entries(targets)) {
    test(name, async ({ page }) => {
      await page.goto('/');
      const target = page.locator(selector);
      for (let i = 0; i < 120; i++) {
        await page.keyboard.press('Tab');
        if (await target.evaluate((link) => link === document.activeElement)) break;
      }
      await expect(target).toBeFocused();
      const focused = (await target.boundingBox())!;
      const pill = (await page.locator('[data-whatsapp-pill]').boundingBox())!;
      const overlaps =
        focused.y < pill.y + pill.height && focused.y + focused.height > pill.y && focused.x < pill.x + pill.width && focused.x + focused.width > pill.x;
      expect(overlaps, `${name} at y=${focused.y}, pill from y=${pill.y}`).toBe(false);
    });
  }
});

test.describe('content scrolled to the bottom edge clears the dock at 375x812', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the last contact form field', async ({ page }) => {
    await page.goto('/');
    const target = page.locator('#hablemos form :is(input, textarea) >> nth=-1');
    await target.evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }));
    const box = (await target.boundingBox())!;
    const dock = (await page.locator('[data-dock]').boundingBox())!;
    expect(box.y + box.height, `ends at ${box.y + box.height}, dock from y=${dock.y}`).toBeLessThanOrEqual(dock.y);
  });
});
