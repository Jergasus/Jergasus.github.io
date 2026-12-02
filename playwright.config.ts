import { defineConfig, devices } from '@playwright/test';

// Timing budgets (tagged @perf) are their own step, `PERF=1 npx playwright test --project=perf`,
// so parallel tests cannot skew them. The project only exists with PERF=1.
// The real-time plaza is a real game scene (Task 4c): Chromium draws it on the GPU, as a visitor's browser does
// (headless Chromium's software GL, SwiftShader, runs it at ~2 fps and every input waits on a frame). ANGLE's
// backend per platform: Metal on macOS, Vulkan on Linux, Direct3D 11 on Windows.
const angle = process.platform === 'darwin' ? 'metal' : process.platform === 'win32' ? 'd3d11' : 'vulkan';
const gpu = { launchOptions: { args: [`--use-angle=${angle}`, '--enable-gpu', '--ignore-gpu-blocklist'] } };
const perf = process.env.PERF === '1' ? [{ name: 'perf', use: { ...devices['Desktop Chrome'], ...gpu }, grep: /@perf/ }] : [];

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  use: { baseURL: 'http://localhost:4173' },
  webServer: {
    // Ruling R4: e2e runs on a production build that also exposes
    // the stage's debug hooks (exposeDebug). The deploy build never sets
    // NEXT_PUBLIC_E2E, so they are compiled out there.
    // The journey's frames: placeholders until the art task's Cycles sequence lands (scripts/journey-placeholder.ts).
    command: 'npx tsx scripts/journey-placeholder.ts --if-missing && NEXT_PUBLIC_E2E=1 npm run build && npm run serve',
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...gpu }, grepInvert: /@perf/ },
    // Every iOS browser is WebKit, and its session history differs: the live site's
    // history tests (tagged @history: the live site's and the stall stories') run there too.
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /(alive|shop)\.spec\.ts$/, grep: /@history/ },
    ...perf,
  ],
});
