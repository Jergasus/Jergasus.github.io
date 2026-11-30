// The contact form in the contact section turns a few answers into a prefilled
// WhatsApp (or email) message; plus the copy rules that hold on every page.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';

const readJson = (path: string) => JSON.parse(readFileSync(join(process.cwd(), path), 'utf8'));
type Form = {
  step1: string;
  step2: string;
  nameLabel: string;
  detailsLabel: string;
  hint: string;
  emailSubject: string;
  send: { whatsapp: string; email: string };
  business: Record<string, string>;
  needs: Record<string, string>;
  message: Record<string, string>;
};
const forms: Record<'es' | 'ca' | 'en', Form> = {
  es: readJson('messages/es.json').contact.form,
  ca: readJson('messages/ca.json').contact.form,
  en: readJson('messages/en.json').contact.form,
};
const PREFIX = { es: '', ca: '/ca', en: '/en' } as const;

for (const locale of ['es', 'ca', 'en'] as const) {
  const f = forms[locale];

  test.describe(`contact form (${locale})`, () => {
    test.use({ reducedMotion: 'reduce' });

    test('builds the WhatsApp and email text from the answers', async ({ page }) => {
      await page.goto(`${PREFIX[locale]}/`);
      const slot = page.locator('[data-contact-form-slot]');
      const wa = slot.getByRole('link', { name: f.send.whatsapp });
      const mail = slot.getByRole('link', { name: f.send.email });

      await slot.getByRole('group', { name: f.step1 }).getByLabel(f.business.hospitality).check();
      await slot.getByRole('group', { name: f.step2 }).getByLabel(f.needs.newSite).check();
      await slot.getByLabel(f.nameLabel).fill('Bar Pepe');

      const expected = [
        f.message.greeting,
        f.message.business.replace('{business}', f.business.hospitality),
        f.message.needs.replace('{needs}', f.needs.newSite),
        f.message.name.replace('{name}', 'Bar Pepe'),
      ].join('\n');

      const waUrl = new URL((await wa.getAttribute('href'))!);
      expect(waUrl.origin + waUrl.pathname).toBe('https://wa.me/34633732440');
      expect(waUrl.searchParams.get('text')).toBe(expected);
      await expect(wa).not.toHaveAttribute('aria-disabled', 'true');

      const mailUrl = new URL((await mail.getAttribute('href'))!);
      expect(mailUrl.protocol).toBe('mailto:');
      expect(mailUrl.searchParams.get('subject')).toBe(f.emailSubject);
      expect(mailUrl.searchParams.get('body')).toBe(expected);

      // A second need is listed, and details close the message once typed.
      await slot.getByRole('group', { name: f.step2 }).getByLabel(f.needs.menu).check();
      await slot.getByLabel(f.detailsLabel).fill('Abrimos en marzo');
      const next = new URL((await wa.getAttribute('href'))!).searchParams.get('text')!;
      expect(next).toContain(`${f.needs.newSite}, ${f.needs.menu}`);
      expect(next.split('\n').at(-1)).toBe(f.message.details.replace('{details}', 'Abrimos en marzo'));
    });

    test('both links are disabled, with a polite reason, until a need is picked', async ({ page }) => {
      await page.goto(`${PREFIX[locale]}/`);
      const slot = page.locator('[data-contact-form-slot]');
      const wa = slot.getByRole('link', { name: f.send.whatsapp });
      const mail = slot.getByRole('link', { name: f.send.email });
      const live = slot.locator('[aria-live="polite"]');

      await expect(wa).toHaveAttribute('aria-disabled', 'true');
      await expect(mail).toHaveAttribute('aria-disabled', 'true');
      await expect(live).toHaveText(f.hint);

      // A click on a disabled link goes nowhere.
      await wa.click({ force: true }); // Playwright treats aria-disabled as not actionable
      await expect(page).toHaveURL(new RegExp(`${PREFIX[locale]}/$`));

      const need = slot.getByRole('group', { name: f.step2 }).getByLabel(f.needs.newSite);
      await need.check();
      await expect(wa).not.toHaveAttribute('aria-disabled', 'true');
      await expect(live).toHaveText('');
      await need.uncheck();
      await expect(wa).toHaveAttribute('aria-disabled', 'true');
      await expect(live).toHaveText(f.hint);
    });
  });
}

test('without a business the message says "other"', async ({ page }) => {
  await page.goto('/');
  const slot = page.locator('[data-contact-form-slot]');
  await slot.getByRole('group', { name: forms.es.step2 }).getByLabel(forms.es.needs.menu).check();
  const href = await slot.getByRole('link', { name: forms.es.send.whatsapp }).getAttribute('href');
  const text = new URL(href!).searchParams.get('text');
  expect(text).toContain(forms.es.message.business.replace('{business}', forms.es.business.other));
});

test('the form fits 375px with 44px targets and no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  const slot = page.locator('[data-contact-form-slot]');
  await slot.scrollIntoViewIfNeeded();
  for (const label of [forms.es.business.hospitality, forms.es.needs.newSite]) {
    const box = await slot.getByLabel(label).locator('xpath=ancestor::label').boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

// ── No prices ────────────────────────────────────────────────────────────

const caseUrls = ['', '/ca', '/en'].flatMap((prefix) =>
  ['le-tigre-cakes', 'questday', 'sakurai', 'rally-voley'].map((slug) => `${prefix}/work/${slug}/`),
);

for (const path of ['/', '/ca/', '/en/', ...caseUrls]) {
  test(`no prices on page (${path})`, async ({ page }) => {
    const response = await page.goto(path);
    // A 404 page has no prices either; make sure the real page is checked.
    expect(response!.status()).toBe(200);
    // Every window's text, open or not.
    const body = await page.textContent('body');
    expect(body).not.toMatch(/€|\bdesde\s+\d|\bfrom\s+\d|\bdes de\s+\d/i);
  });
}

// ── No CV link ────────────────────────────────────────────────────────────

test('no CV link', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('a[href$=".pdf"]')).toHaveCount(0);
});
