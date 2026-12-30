import type { Locator } from '@playwright/test';
import { FAKE_CONTACT } from '../scripts/contact-leaks';

/** Where the contact buttons of the tests' build lead (playwright.config.ts builds it with made-up data). */
export const WHATSAPP = `https://wa.me/${FAKE_CONTACT.phone}`;
export const MAIL = `mailto:${FAKE_CONTACT.email}`;

/** Presses a contact button and says where it leads, without leaving; null when it goes nowhere. */
export async function press(button: Locator, how: 'click' | 'key' = 'click'): Promise<string | null> {
  await button.evaluate(() => {
    const w = window as Window & { __to?: string | null };
    w.__to = null;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      w.__to = this.href;
    };
  });
  // (an aria-disabled button is not actionable to Playwright; a visitor can press it all the same)
  if (how === 'key') await button.press('Enter');
  else await button.click({ force: (await button.getAttribute('aria-disabled')) === 'true' });
  return button.evaluate(() => (window as Window & { __to?: string | null }).__to ?? null);
}
