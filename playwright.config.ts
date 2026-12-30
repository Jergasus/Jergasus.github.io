import { defineConfig, devices } from '@playwright/test';
import { FAKE_CONTACT } from './scripts/contact-leaks';

// The world is drawn by the GPU, as in a visitor's browser: headless Chromium would do it by software, fifty times
// slower. ANGLE's backend per platform: Metal on macOS, Vulkan on Linux, Direct3D 11 on Windows.
const angle = process.platform === 'darwin' ? 'metal' : process.platform === 'win32' ? 'd3d11' : 'vulkan';
const gpu = { launchOptions: { args: [`--use-angle=${angle}`, '--enable-gpu', '--ignore-gpu-blocklist'] } };
// Reference screenshots (tagged @visual) are their own step, `npm run test:visual`: they change only with a visual
// change meant on purpose. The project only exists with VISUAL=1.
const visual = process.env.VISUAL === '1' ? [{ name: 'visual', use: { ...devices['Desktop Chrome'], ...gpu }, grep: /@visual/ }] : [];
const PORT = process.env.E2E_PORT ?? '4173', URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  // each page draws a whole world: more at a time only slow each other down
  workers: 2,
  use: { baseURL: URL },
  // A screenshot may differ by anti-aliasing, never by a moved or recoloured element.
  expect: { toHaveScreenshot: { threshold: 0.05, maxDiffPixels: 100 } },
  webServer: {
    // The tests run on a production build with the engine's hooks (window.__caida) in it. The one that goes out never
    // sets NEXT_PUBLIC_E2E, so it has none. The contact data is made up.
    command: `NEXT_PUBLIC_E2E=1 CONTACT_PHONE=${FAKE_CONTACT.phone} CONTACT_EMAIL=${FAKE_CONTACT.email} npm run build && npx serve out -l ${PORT} --no-clipboard`,
    url: URL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...gpu }, grepInvert: /@visual/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, grepInvert: /@visual/ },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, grepInvert: /@visual/ },
    { name: 'iphone', use: { ...devices['iPhone 15'] }, grepInvert: /@visual/ },
    ...visual,
  ],
});
