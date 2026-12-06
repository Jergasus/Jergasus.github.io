import { test as base, expect } from '@playwright/test';

// React reports a hydration mismatch as a recoverable error: a console error
// (or an uncaught error in production builds, where the message is the
// minified #418-#425 family). Any of them fails the test that saw it.
const HYDRATION = /hydrat|did not match|Minified React error #(418|419|421|422|423|425)\b/i;

export const test = base.extend({
  page: async ({ page }, run) => {
    // The film's last resort (lite still too slow: the calm page) stays off under the suite's parallel load;
    // calm.spec.ts turns it back on where it tests it.
    await page.addInitScript(() => {
      (window as Window & { __filmNoRescue?: boolean }).__filmNoRescue = true;
    });
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && HYDRATION.test(message.text())) errors.push(message.text());
    });
    page.on('pageerror', (error) => {
      if (HYDRATION.test(`${error.name}: ${error.message}`)) errors.push(error.message);
    });
    await run(page);
    expect(errors, 'React hydration errors').toEqual([]);
  },
});

export { expect };
