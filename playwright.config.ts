import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  use: { baseURL: 'http://localhost:4173' },
  webServer: {
    // Ruling R4: e2e runs on a production build that also exposes
    // the stage's debug hooks (exposeDebug). The deploy build never sets
    // NEXT_PUBLIC_E2E, so they are compiled out there.
    command: 'NEXT_PUBLIC_E2E=1 npm run build && npm run serve',
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, grepInvert: /@perf/ },
    // Every iOS browser is WebKit, and its session history differs: the live site's
    // history tests (tagged @history) run there too.
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: /alive\.spec\.ts$/, grep: /@history/ },
    // Timing budgets (tagged @perf) run alone, after the rest, so parallel tests cannot skew them.
    { name: 'perf', use: { ...devices['Desktop Chrome'] }, grep: /@perf/, dependencies: ['chromium', 'webkit'], fullyParallel: false },
  ],
});
