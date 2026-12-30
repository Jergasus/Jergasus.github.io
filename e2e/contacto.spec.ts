import { abre, expect, HOME, LOCALES, pon, quieta, test } from './fixtures';
import { MAIL, press, WHATSAPP } from './press';

const MESSAGE = {
  es: 'Hola Jesús, he visto tu portfolio y me gustaría hablar de una web.',
  ca: 'Hola, Jesús. He vist el teu portfolio i m’agradaria parlar d’un web.',
  en: 'Hi Jesús, I’ve seen your portfolio and I’d like to talk about a website.',
};
const SUBJECT = { es: 'Una web para mi negocio', ca: 'Un web per al meu negoci', en: 'A website for my business' };

for (const l of LOCALES) {
  test(`${l}: WhatsApp and the email open with the message written`, async ({ page }) => {
    await abre(page, HOME[l]);
    await pon(page, 'contacto');
    const contacto = page.locator('[data-parada=contacto]');
    const wa = new URL(await press(contacto.getByRole('button', { name: 'WhatsApp' })) as string);
    expect(wa.origin + wa.pathname).toBe(WHATSAPP);
    expect(wa.searchParams.get('text')).toBe(MESSAGE[l]);
    const mail = new URL(await press(contacto.locator('.vias button'), 'key') as string);
    expect(`mailto:${mail.pathname}`).toBe(MAIL);
    expect([mail.searchParams.get('subject'), mail.searchParams.get('body')]).toEqual([SUBJECT[l], MESSAGE[l]]);
    expect(await contacto.locator('.vias a').evaluateAll((a) => a.map((e) => new URL((e as HTMLAnchorElement).href).host))).toEqual(['www.linkedin.com', 'github.com', 'www.instagram.com']);
  });
}

for (const l of LOCALES) test(`${l}: on a phone the title has no WhatsApp, and «Contact» in the menu takes a finger to it`, async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 375, height: 553 }, hasTouch: true });
  await abre(page, HOME[l]);
  await pon(page, 'titulo');
  await expect(page.getByText('WhatsApp')).toHaveCount(1); // the one of its own stop
  await page.locator('.titulo nav a[href="#contacto"]').tap();
  await quieta(page, 'contacto');
  expect(await press(page.locator('[data-parada=contacto] .principal'))).toContain(WHATSAPP);
  await page.close();
});
