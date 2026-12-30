import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { FAKE_CONTACT } from './scripts/contact-leaks';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
    environment: 'node',
    passWithNoTests: true,
    // made-up contact data, as in the browser tests: the real one is never needed here
    env: { CONTACT_PHONE: FAKE_CONTACT.phone, CONTACT_EMAIL: FAKE_CONTACT.email },
  },
});
