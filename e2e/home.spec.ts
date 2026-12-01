import AxeBuilder from '@axe-core/playwright';
import { getProject } from '@/content/projects';
import { BEATS, CASES, PRODUCTS, SECTION_ORDER } from '@/content/showcase';
import { contact } from '@/content/contact';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';

// JSON is read from disk: Playwright's ESM loader needs import attributes
// that the app's own JSON imports do not carry.
const readJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
type Statement = { statement: string };
type Messages = {
  home: { readCase: string; visitSite: string };
  showcase: {
    hero: Statement & { kicker: string };
    opening: Statement;
    process: Statement;
    products: Statement;
    contact: Statement;
  };
};
const es: Messages = readJson('messages/es.json');
const ca: Messages = readJson('messages/ca.json');
const en: Messages = readJson('messages/en.json');
const status: { currentlyBuilding: Record<'es' | 'ca' | 'en', string> } = readJson('content/status.json');

/** A statement as it reads on the page: the highlight tag is markup, not text. */
const plain = (message: string) => message.replace(/<\/?\w+>/g, '');

// The HTML-first home (spec §8.1): seven sections in story order on their
// colour blocks, and the footer. It must be complete without the 3D stage, so
// everything here runs on the plain document. Reduced motion, so nothing is
// mid-animation.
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
  const statements = {
    opening: messages.showcase.opening.statement,
    process: messages.showcase.process.statement,
    products: messages.showcase.products.statement,
    contact: messages.showcase.contact.statement,
  };

  for (const viewport of SIZES) {
    test.describe(`${locale} at ${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport });

      test('the seven sections in order, each with its heading, no sideways scroll', async ({ page }) => {
        const response = await page.goto(`${prefix}/`);
        expect(response!.status()).toBe(200);
        await page.evaluate(() => document.fonts.ready);

        const stops = await page
          .locator('[data-stage-stop]')
          .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-stage-stop')));
        expect(stops).toEqual([...SECTION_ORDER]);
        for (const stop of SECTION_ORDER) {
          const section = page.locator(`[data-stage-stop="${stop}"]`);
          await expect(section).toHaveAttribute('id', stop);
          await expect(section.locator(':is(h1, h2)').first()).toHaveAttribute('tabindex', '-1');
        }

        // The hero: one h1, his name in the kicker and the statement.
        await expect(page.locator('h1')).toHaveCount(1);
        const h1 = page.locator('#hero h1');
        await expect(h1).toBeVisible();
        await expect(h1).toContainText('Jesús García');
        await expect(h1).toContainText(plain(messages.showcase.hero.statement));

        for (const [id, statement] of Object.entries(statements)) {
          await expect(page.locator(`#${id} h2`).first(), id).toHaveText(plain(statement));
        }
        for (const slug of CASES) {
          await expect(page.locator(`#${slug} h2`)).toHaveText(getProject(slug)!.name);
        }
        await expect(page.locator('#contact [data-contact-form-slot]')).toHaveCount(1);

        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
        expect(fits).toBe(true);
      });

      test('every section sits on its own colour block', async ({ page }) => {
        await page.goto(`${prefix}/`);
        for (const { id, backdrop } of BEATS) {
          const section = page.locator(`#${id}`);
          await expect(section).toHaveAttribute('data-backdrop', backdrop);
          const [actual, token] = await section.evaluate((node, name) => {
            const probe = document.createElement('div');
            probe.style.background = `var(--bd-${name})`;
            document.body.append(probe);
            const resolved = getComputedStyle(probe).backgroundColor;
            probe.remove();
            return [getComputedStyle(node).backgroundColor, resolved];
          }, backdrop);
          expect(token, `--bd-${backdrop} is defined`).not.toBe('rgba(0, 0, 0, 0)');
          expect(actual, id).toBe(token);
        }
      });

      test('the cases link to their live sites and case studies', async ({ page }) => {
        await page.goto(`${prefix}/`);
        for (const slug of CASES) {
          const project = getProject(slug)!;
          const card = page.locator(`#${slug} [data-card]`);
          await expect(card).toHaveCount(1);
          await expect(page.locator(`#${slug} [data-ui]`)).toHaveCount(1);
          const visit = card.locator(`a[href="${project.liveUrl}"]`);
          await expect(visit).toHaveCount(1);
          await expect(visit).toHaveAttribute('target', '_blank');
          await expect(visit).toHaveAttribute('rel', /\bnoopener\b/);
          await expect(visit).toContainText(messages.home.visitSite);
          const read = card.locator('a[href*="/work/"]');
          if (project.hasCaseStudy) {
            await expect(read).toHaveAttribute('href', `${prefix}/work/${slug}/`);
            await expect(read).toContainText(messages.home.readCase);
          } else {
            await expect(read).toHaveCount(0);
          }
        }
        // Both client sites have a case page.
        await expect(page.locator('#le-tigre-cakes [data-card] a[href*="/work/"]')).toHaveCount(1);
        await expect(page.locator('#los-3-toboganes [data-card] a[href*="/work/"]')).toHaveCount(1);
      });

      test('the products strip links three case pages', async ({ page }) => {
        await page.goto(`${prefix}/`);
        const cards = page.locator('#products [data-product]');
        await expect(cards).toHaveCount(PRODUCTS.length);
        for (const slug of PRODUCTS) {
          const link = page.locator(`#products a[href="${prefix}/work/${slug}/"]`);
          await expect(link).toHaveCount(1);
          await expect(link).toContainText(getProject(slug)!.name);
        }
      });

      test('the index jumps to the process and focuses its heading', async ({ page }) => {
        await page.goto(`${prefix}/`);
        const index = page.locator('nav[data-section-index]');
        await expect(index).toBeVisible();
        await expect(index).toHaveAttribute('aria-label', /\S/);
        await expect(index.locator('a')).toHaveCount(SECTION_ORDER.length);
        await index.locator('a[href="#process"]').click();
        await expect(page).toHaveURL(/#process$/);
        await expect(page.locator('#process h2')).toBeFocused();
        await expect(page.locator('#process h2')).toBeInViewport();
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

  test(`${locale}: the contact section offers WhatsApp, email and Instagram directly`, async ({ page }) => {
    await page.goto(`${prefix}/`);
    const section = page.locator('#contact');
    await expect(section.locator('a[href^="https://wa.me/34633732440?text="]').first()).toBeVisible();
    await expect(section.locator(`a[href="mailto:${contact.email}"]`)).toHaveCount(1);
    await expect(section.locator(`a[href="${contact.instagram}"]`)).toContainText(contact.instagramHandle);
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
}

// The static tier shows the approved renders as the shop's stand-in; any
// other tier hides them (the live canvas takes their place).
test('the stills show only while the stage is static or failed', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-stage', 'static');
  const still = page.locator('#hero [data-stage-still]');
  await expect(still).toBeVisible();
  for (const tier of ['pending', 'ready']) {
    await page.evaluate((value) => (document.documentElement.dataset.stage = value), tier);
    await expect(still, tier).toBeHidden();
  }
  await page.evaluate(() => (document.documentElement.dataset.stage = 'failed'));
  await expect(still).toBeVisible();
});

// Review Focus 5: a keyboard-only visitor jumps with the footer's link back to
// the hero and lands on its heading, so the next Tab continues from there.
for (const viewport of SIZES) {
  test(`keyboard: the footer link back to the hero focuses its heading (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const target = page.locator('footer a[href="#hero"]');
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press('Tab');
      if (await target.evaluate((link) => link === document.activeElement)) break;
    }
    await expect(target).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#hero$/);
    await expect(page.locator('#hero h1')).toBeFocused();
  });
}

// A deep link lands on the section's heading too, so the next Tab starts there.
test('a deep link to a section focuses its heading on load', async ({ page }) => {
  await page.goto('/#le-tigre-cakes');
  await expect(page.locator('#le-tigre-cakes h2')).toBeFocused();
});

// WCAG 2.2 SC 2.4.11 (Focus Not Obscured): a focused control is never hidden
// behind the fixed dock (the WhatsApp pill and the index). axe cannot see this.
test.describe('focus stays clear of the dock at 375x812', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  const targets = {
    'a contact link': '#contact a[href^="mailto:"] >> nth=-1',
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

// Scrolled until it sits at the bottom edge of the viewport, content is never under the fixed dock.
test.describe('content scrolled to the bottom edge clears the dock at 375x812', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  const targets = {
    'the last process step': '.process__step >> nth=-1',
    'the last contact form field': '#contact form :is(input, textarea) >> nth=-1',
  };

  for (const [name, selector] of Object.entries(targets)) {
    test(name, async ({ page }) => {
      await page.goto('/');
      const target = page.locator(selector);
      await target.evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }));
      const box = (await target.boundingBox())!;
      const dock = (await page.locator('[data-dock]').boundingBox())!;
      expect(box.y + box.height, `${name} ends at ${box.y + box.height}, dock from y=${dock.y}`).toBeLessThanOrEqual(dock.y);
    });
  }
});

// A short phone (375 x 667): the pinned case card grows up from the dock, so none of its actions
// ends up under the index or the WhatsApp pill.
test.describe('case cards on a short phone (375 x 667)', () => {
  test.use({ viewport: { width: 375, height: 667 }, reducedMotion: 'reduce' });

  for (const slug of ['le-tigre-cakes', 'los-3-toboganes'] as const) {
    test(`${slug}: every action is clear of the dock`, async ({ page }) => {
      await page.goto(`/#${slug}`);
      const actions = page.locator(`#${slug} .case-card__actions :is(a, button)`);
      await expect(actions.first()).toBeVisible();
      const dockTop = (await page.locator('[data-section-index]').boundingBox())!.y;
      for (const action of await actions.all()) {
        const box = (await action.boundingBox())!;
        expect(box.y + box.height, await action.innerText()).toBeLessThanOrEqual(dockTop);
      }
    });
  }
});
