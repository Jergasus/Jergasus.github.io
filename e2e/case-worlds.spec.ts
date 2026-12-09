import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { CASE_SHOTS } from '@/content/caseShots';
import { HERO_LEAD } from '@/features/case/ShotPicture';
import { expect, test } from './fixtures';

/*
 * Task 7: each product's case page lives in its product's own world (its palette, its type feel, its real screens),
 * and all five case pages share one frame in the home's ink language (the way back, the brush rule, the seal, the
 * neighbours and the languages).
 */
test.use({ reducedMotion: 'reduce' });

const PRODUCTS = ['questday', 'sakurai', 'rally-voley'] as const;
const CASES = ['le-tigre-cakes', 'los-3-toboganes', ...PRODUCTS] as const;
const WASHI = 'rgb(242, 233, 213)';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const main = (page: Page) => page.getByRole('main');

test('each product page is set in its own world', async ({ page }) => {
  const grounds: string[] = [];
  for (const slug of PRODUCTS) {
    await page.goto(`/work/${slug}/`);
    await expect(main(page), slug).toHaveAttribute('data-world', slug);
    grounds.push(await page.locator('[data-world-hero]').evaluate((el) => getComputedStyle(el).backgroundColor));
  }
  // three different grounds, none of them the old template's cream or grey
  expect(new Set(grounds).size).toBe(3);
  for (const ground of grounds) expect(['rgb(241, 234, 219)', 'rgb(215, 214, 211)']).not.toContain(ground);
});

test('a product hero is composed from two real captures, one behind and one laid over it', async ({ page }) => {
  // Catalan pages show the Spanish UI (QuestDay and SakurAI exist in es and en only)
  for (const [prefix, lang] of [['', 'es'], ['/ca', 'es'], ['/en', 'en']] as const) {
    for (const slug of PRODUCTS) {
      await page.goto(`${prefix}/work/${slug}/`);
      const hero = page.locator('[data-world-hero]');
      for (const device of ['back', 'front'] as const) {
        const img = hero.locator(`[data-shot-role="${device}"] img`);
        await expect(img, `${slug} ${device}`).toHaveCount(1);
        await expect(img).toHaveAttribute('width', /\d+/);
        await expect(img).toHaveAttribute('height', /\d+/);
        // the alt describes the screen (a sentence, not "screenshot of X")
        expect((await img.getAttribute('alt'))!.length, `${slug} ${device} alt`).toBeGreaterThan(40);
        // a capture taken in both languages shows the page's; one taken once (Rally Voley's Spanish-only app,
        // SakurAI's widget with the product's own Spanish answers) carries no language in its name
        const src = (await img.getAttribute('src'))!;
        expect(src).toMatch(new RegExp(`^/cases/${slug}/`));
        if (CASE_SHOTS[slug].hero[device].localized) expect(src, `${slug} ${lang}`).toContain(`.${lang}-`);
        else expect(src, `${slug} ${device}`).not.toMatch(/\.(es|en)-/);
      }
      // the hero's pictures load at once; the body's wait for the scroll
      await expect(hero.locator('img[loading="lazy"]')).toHaveCount(0);
      const body = page.locator('[data-shot-body] img');
      expect(await body.count(), slug).toBeGreaterThan(0);
      for (const img of await body.all()) await expect(img).toHaveAttribute('loading', 'lazy');
      // (a localized body capture follows the page's language too: SakurAI's dashboard card)
      for (const [i, shot] of CASE_SHOTS[slug].body.entries()) {
        if (shot.localized) expect(await body.nth(i).getAttribute('src'), `${slug} body ${i}`).toContain(`.${lang}-`);
      }
    }
  }
});

test('Rally Voley says it is in development and links nowhere it cannot go', async ({ page }) => {
  for (const [prefix, status] of [['', 'En desarrollo'], ['/ca', 'En desenvolupament'], ['/en', 'Building']] as const) {
    await page.goto(`${prefix}/work/rally-voley/`);
    await expect(page.locator('[data-world-hero]').getByText(status, { exact: true })).toBeVisible();
    await expect(main(page).locator('a[target="_blank"]')).toHaveCount(0);
  }
});

test('the five case pages share one ink frame', async ({ page }) => {
  const treatments = new Set<string>();
  for (const prefix of ['', '/ca', '/en']) {
    for (const slug of CASES) {
      const url = `${prefix}/work/${slug}/`;
      await page.goto(url);
      const back = page.locator('[data-frame="back"]');
      await expect(back, url).toHaveAttribute('href', `${prefix}/#plaza`);
      const foot = page.locator('[data-frame="foot"]');
      await expect(foot.locator('[data-seal]'), url).toHaveCount(1);
      await expect(foot.locator('[data-brush-rule]'), url).toHaveCount(1);
      await expect(foot.getByRole('navigation').getByRole('link'), url).toHaveCount(3);
      const style = await Promise.all([
        back.evaluate((el) => getComputedStyle(el).backgroundColor),
        foot.evaluate((el) => getComputedStyle(el).backgroundColor),
        page.locator('[data-language-switcher] ul').evaluate((el) => getComputedStyle(el).backgroundColor),
      ]);
      expect(style[0], url).toBe(WASHI);
      expect(style[1], url).toBe(WASHI);
      treatments.add(style.join('|'));
    }
  }
  expect(treatments.size).toBe(1);
});

test('frame and hero targets are at least 44 px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const slug of CASES) {
    await page.goto(`/work/${slug}/`);
    const targets = page.locator('[data-frame] a, [data-language-switcher] a, [data-world-hero] a');
    for (const target of await targets.all()) {
      const box = (await target.boundingBox())!;
      expect(Math.min(box.width, box.height), `${slug}: ${await target.innerText()}`).toBeGreaterThanOrEqual(44);
    }
  }
});

test.describe('375 px', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test('no case page scrolls sideways', async ({ page }) => {
    for (const prefix of ['', '/ca', '/en']) {
      for (const slug of CASES) {
        await page.goto(`${prefix}/work/${slug}/`);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${prefix}/${slug}`).toBeLessThanOrEqual(0);
      }
    }
  });
});

for (const prefix of ['', '/ca', '/en']) {
  for (const slug of PRODUCTS) {
    test(`axe finds nothing on ${prefix}/work/${slug}/`, async ({ page }) => {
      await page.goto(`${prefix}/work/${slug}/`);
      await page.evaluate(() => document.fonts.ready);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`))).toEqual([]);
    });
  }
}

// SakurAI's serif is its page's alone: every other page never asks for it (and SakurAI's does, so this is not vacuous).
test('only SakurAI fetches the serif face', async ({ page }) => {
  await page.goto('/work/sakurai/');
  await page.evaluate(() => document.fonts.ready);
  const serif = await page.evaluate(() => {
    for (const sheet of Array.from(document.styleSheets)) {
      for (const rule of Array.from(sheet.cssRules)) {
        if (rule instanceof CSSFontFaceRule && /serif/i.test(rule.style.fontFamily) && !/fallback/i.test(rule.style.fontFamily)) {
          // the url is relative to its stylesheet
          const url = rule.style.getPropertyValue('src').match(/url\("?([^")]+)"?\)/)?.[1];
          return url ? new URL(url, sheet.href ?? location.href).href : null;
        }
      }
    }
    return null;
  });
  expect(serif, 'the serif @font-face').not.toBeNull();
  const file = new URL(serif!).pathname;
  const fetched = (url: string) => new URL(url).pathname === file;
  const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name));
  expect(loaded.some(fetched), `SakurAI fetches ${file}`).toBe(true);

  for (const path of ['/work/questday/', '/ca/work/rally-voley/', '/en/work/le-tigre-cakes/', '/trabajos/', '/']) {
    const requests: string[] = [];
    const listener = (request: { url: () => string }) => requests.push(request.url());
    page.on('request', listener);
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    page.off('request', listener);
    expect(requests.filter(fetched), path).toEqual([]);
  }
});

test('a product page preloads its hero lead in AVIF and rings the WhatsApp pill in its ground', async ({ page }) => {
  for (const [prefix, slug] of PRODUCTS.flatMap((x) => ['', '/en'].map((p) => [p, x] as const))) {
    await page.goto(`${prefix}/work/${slug}/`);
    const preload = page.locator('link[rel="preload"][as="image"][type="image/avif"]');
    await expect(preload, slug).toHaveCount(1);
    // the very image the hero renders first (its lead, HERO_LEAD): the same AVIF srcset and sizes (fix round 1, m7)
    const lead = page.locator(`[data-world-hero] [data-shot-role="${HERO_LEAD[slug]}"] source[type="image/avif"]`);
    expect(await preload.getAttribute('imagesrcset'), `${prefix} ${slug}`).toBe(await lead.getAttribute('srcset'));
    expect(await preload.getAttribute('imagesizes'), `${prefix} ${slug}`).toBe(await lead.getAttribute('sizes'));
    const ring = await page.locator('[data-whatsapp-pill]').evaluate((el) => getComputedStyle(el).boxShadow);
    const ground = await main(page).evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(ring, slug).toContain(`${ground} 0px 0px 0px 4px`);
  }
});

test('one heading order on a product page: h1, then h2 sections, then h3 decisions', async ({ page }) => {
  for (const slug of PRODUCTS) {
    await page.goto(`/work/${slug}/`);
    const levels = await main(page).locator('h1, h2, h3, h4').evaluateAll((els) => els.map((el) => Number(el.tagName[1])));
    expect(levels[0], slug).toBe(1);
    for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1], `${slug} at ${i}`).toBeLessThanOrEqual(1);
  }
});

// Task 9, point 6 (owner: "abajo aparece un hueco que no debería aparecer", "se ve un hueco gris"): no frame shows its
// ground under or around its capture. Every shot on the three pages, at a phone, a tablet and a desktop width, in
// every language: the picture fills its frame's inner box (within 1 px), and the hero has no visible caption left
// for SakurAI (its fact is in the alt).
for (const width of [375, 768, 1440]) {
  test(`every capture fills its frame exactly, hero and body (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const prefix of ['', '/ca', '/en']) {
      for (const slug of PRODUCTS) {
        await page.goto(`${prefix}/work/${slug}/`);
        const frames = page.locator('[data-shot-device]');
        const n = await frames.count();
        expect(n, slug).toBeGreaterThanOrEqual(3);
        // the lazy ones in view, and every picture decoded at its size
        for (let i = 0; i < n; i++) await frames.nth(i).scrollIntoViewIfNeeded();
        await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('[data-shot-device] img')].every((img) => img.complete && img.naturalWidth > 0))).toBe(true);
        const gaps = await frames.evaluateAll((els) =>
          els.map((frame) => {
            const img = frame.querySelector('img')!;
            // untransformed layout boxes (the frames are tilted in some worlds): the frame's inner box against the picture
            return { id: img.currentSrc.split('/').pop(), w: frame.clientWidth - img.offsetWidth, h: frame.clientHeight - img.offsetHeight, frameH: frame.clientHeight, imgH: img.offsetHeight };
          }),
        );
        for (const g of gaps) {
          expect(Math.abs(g.w), `${prefix}/work/${slug} ${g.id}: width gap`).toBeLessThanOrEqual(1);
          expect(Math.abs(g.h), `${prefix}/work/${slug} ${g.id}: height gap (frame ${g.frameH}, picture ${g.imgH})`).toBeLessThanOrEqual(1);
        }
      }
    }
  });
}

test('SakurAI\'s hero carries no visible caption; what it said is in the captures\' alts', async ({ page }) => {
  for (const prefix of ['', '/ca', '/en']) {
    await page.goto(`${prefix}/work/sakurai/`);
    await expect(page.locator('[data-world-hero] figcaption')).toHaveCount(0);
    const alt = (await page.locator('[data-world-hero] [data-shot-role="back"] img').getAttribute('alt'))!;
    expect(alt).toContain('getsakurai.com');
  }
});
