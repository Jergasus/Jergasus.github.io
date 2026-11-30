import AxeBuilder from '@axe-core/playwright';
import { projects } from '@/content/projects';
import { STOP_ORDER } from '@/content/stalls';
import { contact } from '@/content/contact';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';

// JSON is read from disk: Playwright's ESM loader needs import attributes
// that the app's own JSON imports do not carry.
const readJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
type Messages = { business: Record<'heading' | 'step1Label' | 'step2Label' | 'step3Label', string> };
const es: Messages = readJson('messages/es.json');
const ca: Messages = readJson('messages/ca.json');
const en: Messages = readJson('messages/en.json');
const status: { currentlyBuilding: Record<'es' | 'ca' | 'en', string> } = readJson('content/status.json');

// The HTML-first home (spec §8.1): eight street stops in walking order, one
// section per project stall, the empty stall, the shrine and the footer. It
// must be complete without the 3D street, so everything here runs on the
// plain document. Reduced motion, so nothing is mid-animation.
test.use({ reducedMotion: 'reduce' });

const LOCALES = [
  { locale: 'es', prefix: '', messages: es },
  { locale: 'ca', prefix: '/ca', messages: ca },
  { locale: 'en', prefix: '/en', messages: en },
] as const;

const SIZES = [
  { width: 375, height: 812 },
  { width: 1440, height: 900 },
] as const;

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const { locale, prefix, messages } of LOCALES) {
  for (const viewport of SIZES) {
    test.describe(`${locale} at ${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport });

      test('the street: stops, stalls, links and no sideways scroll', async ({ page }) => {
        const response = await page.goto(`${prefix}/`);
        expect(response!.status()).toBe(200);
        await page.evaluate(() => document.fonts.ready);

        const stops = await page
          .locator('[data-street-stop]')
          .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-street-stop')));
        expect(stops).toEqual([...STOP_ORDER]);
        for (const stop of STOP_ORDER) {
          await expect(page.locator(`[data-street-stop="${stop}"]`)).toHaveAttribute('id', stop);
          await expect(page.locator(`[data-street-stop="${stop}"] :is(h1, h2)`).first()).toHaveAttribute(
            'tabindex',
            '-1',
          );
        }

        for (const project of projects) {
          const section = page.locator(`[data-street-stop="${project.slug}"]`);
          await expect(section.getByRole('heading', { name: project.name })).toBeVisible();
          if (project.liveUrl) {
            const live = section.locator(`a[href="${project.liveUrl}"]`);
            await expect(live).toHaveCount(1);
            await expect(live).toHaveAttribute('target', '_blank');
            await expect(live).toHaveAttribute('rel', /\bnoopener\b/);
          }
          if (project.hasCaseStudy) {
            await expect(section.locator(`a[href="${prefix}/work/${project.slug}/"]`)).toHaveCount(1);
          }
        }
        await expect(page.locator('[data-street-stop="yokaido"] a[href^="http"]')).toHaveCount(0);

        const fits = await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        );
        expect(fits).toBe(true);
      });

      test('no axe violations', async ({ page }) => {
        await page.goto(`${prefix}/`);
        await page.evaluate(() => document.fonts.ready);
        const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
        expect(
          violations.flatMap((violation) =>
            violation.nodes.map((node) => `${violation.id}: ${node.target.join(' ')}`),
          ),
        ).toEqual([]);
      });
    });
  }

  test(`${locale}: the WhatsApp pill stays in view down to the footer`, async ({ page }) => {
    await page.goto(`${prefix}/`);
    const pill = page.locator('[data-whatsapp-pill]');
    await expect(pill).toHaveAttribute('href', /^https:\/\/wa\.me\/34633732440\?text=/);
    await expect(pill).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('footer')).toBeInViewport();
    await expect(pill).toBeInViewport();
  });

  test(`${locale}: the footer carries every channel and what is being built`, async ({ page }) => {
    await page.goto(`${prefix}/`);
    const footer = page.locator('footer');
    await expect(footer.locator(`a[href="mailto:${contact.email}"]`)).toContainText(contact.email);
    await expect(footer.locator(`a[href="${contact.github}"]`)).toHaveCount(1);
    await expect(footer.locator(`a[href="${contact.linkedin}"]`)).toHaveCount(1);
    await expect(footer.locator(`a[href="${contact.instagram}"]`)).toContainText(contact.instagramHandle);
    await expect(footer).toContainText(status.currentlyBuilding[locale]);
  });

  test(`${locale}: the empty stall pitches a website in three steps`, async ({ page }) => {
    await page.goto(`${prefix}/`);
    const stall = page.locator('[data-street-stop="tu-negocio"]');
    await expect(stall.getByRole('heading', { name: messages.business.heading })).toBeVisible();
    const steps = stall.locator('ol > li');
    await expect(steps).toHaveCount(3);
    for (const [index, label] of [
      messages.business.step1Label,
      messages.business.step2Label,
      messages.business.step3Label,
    ].entries()) {
      await expect(steps.nth(index)).toContainText(label);
    }
  });
}

// Review Focus 5: a keyboard-only visitor jumps through the stall index and
// lands on the stall's heading, so the next Tab continues from there.
for (const viewport of SIZES) {
  test(`keyboard: the stall index jumps to 三 and focuses its heading (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const target = page.locator('[data-stall-index] a[href="#sakurai"]');
    await expect(target).toContainText('三');
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      if (await target.evaluate((link) => link === document.activeElement)) break;
    }
    await expect(target).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#sakurai$/);
    const heading = page.locator('#sakurai h2');
    await expect(heading).toHaveText('SakurAI');
    await expect(heading).toBeFocused();
  });
}

// A deep link lands on the stop's heading too, so the next Tab starts there.
test('a deep link to a stall focuses its heading on load', async ({ page }) => {
  await page.goto('/#sakurai');
  await expect(page.locator('#sakurai h2')).toBeFocused();
});

// WCAG 2.2 SC 2.4.11 (Focus Not Obscured): a focused control is never hidden
// behind the fixed dock (stall index and WhatsApp pill). axe cannot see this.
test.describe('focus stays clear of the dock at 375x812', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  const targets = {
    'a shrine link': '#shrine a[href^="mailto:"] >> nth=-1',
    'the last footer link': 'footer a >> nth=-1',
  };

  for (const [name, selector] of Object.entries(targets)) {
    test(name, async ({ page }) => {
      await page.goto('/');
      const target = page.locator(selector);
      for (let i = 0; i < 80; i++) {
        await page.keyboard.press('Tab');
        if (await target.evaluate((link) => link === document.activeElement)) break;
      }
      await expect(target).toBeFocused();
      const focused = (await target.boundingBox())!;
      const dock = (await page.locator('[data-dock]').boundingBox())!;
      const overlaps =
        focused.y < dock.y + dock.height &&
        focused.y + focused.height > dock.y &&
        focused.x < dock.x + dock.width &&
        focused.x + focused.width > dock.x;
      expect(overlaps, `${name} at y=${focused.y}, dock from y=${dock.y}`).toBe(false);
    });
  }
});
