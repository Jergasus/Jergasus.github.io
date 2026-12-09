/**
 * One-time capture script for project preview screenshots.
 *
 * Run locally with:  npx tsx scripts/capture-previews.ts
 *
 * Requirements:
 *   - Playwright is installed (devDependency @playwright/test)
 *   - For the Rally Voley capture: RALLY_VOLEY_DIR points at a checkout of the Rally Voley app (its dev server is
 *     started there); without it that capture is skipped
 *   - Internet access for Le Tigre Cakes, QuestDay and SakurAI
 *
 * Output: assets/raw-previews/{le-tigre-cakes,los-3-toboganes,questday,sakurai,rally-voley}.png
 * Then run: npm run images   to convert + resize to public/previews/
 *
 * This script is NEVER imported by src/ and must NOT run in CI or npm test.
 */
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';

const OUT = path.resolve(process.cwd(), 'assets/raw-previews');
await mkdir(OUT, { recursive: true });

const VIEWPORT = { width: 1440, height: 900 };
/** ONLY=los-3-toboganes,questday captures just those (the others' raw files stay as they are). */
const ONLY = process.env.ONLY?.split(',');
const want = (slug: string) => !ONLY || ONLY.includes(slug);

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Wait until a URL returns a non-error HTTP status. */
async function waitForServer(url: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (res.ok || res.status < 500) return;
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server at ${url} did not start within ${timeoutMs}ms`);
}

// ── Launch browser ────────────────────────────────────────────────────────────

const browser = await chromium.launch({ headless: true });

// ── 0. Le Tigre Cakes ─────────────────────────────────────────────────────────

if (want('le-tigre-cakes')) {
  console.log('Capturing Le Tigre Cakes…');
  const ctx = await browser.newContext({ viewport: VIEWPORT, reducedMotion: 'reduce' });
  const page = await ctx.newPage();

  await page.goto('https://le-tigre-cakes.vercel.app', { waitUntil: 'networkidle', timeout: 60_000 });

  // The preloader plays the café-doors intro before the hero shows
  await page.waitForTimeout(8_000);

  const buf = await page.screenshot({ type: 'png', fullPage: false, clip: { x: 0, y: 0, width: 1440, height: 900 } });
  await writeFile(path.join(OUT, 'le-tigre-cakes.png'), buf);
  await ctx.close();
  console.log('  saved le-tigre-cakes.png');
}

// ── 0b. Los Tres Toboganes ────────────────────────────────────────────────────

if (want('los-3-toboganes')) {
  console.log('Capturing Los Tres Toboganes…');
  // Fix round 1, m6: at 1440 x 900 its hero ends at 785 px, so the preview ended on the next section's heading (Task
  // 9 first hid that section, leaving a quarter of blank paper). At 1152 x 720, a real 16:10 screen, the hero fills it
  // to 697 px and the rest is the next section's own top margin: nothing cut, nothing hidden. Captured at 2x, so the
  // 1600 x 1000 preview is a downscale.
  const ctx = await browser.newContext({ viewport: { width: 1152, height: 720 }, deviceScaleFactor: 2, reducedMotion: 'reduce', timezoneId: 'Europe/Madrid' });
  const page = await ctx.newPage();
  // as capture-shots.ts: Tuesday 2026-12-01 at 20:00 Madrid, inside its hours, so the live badge reads open
  await page.clock.install({ time: new Date('2026-12-01T20:00:00+01:00') });

  await page.goto('https://los-3-toboganes.vercel.app/es', { waitUntil: 'networkidle', timeout: 60_000 });
  await page.waitForTimeout(4_000);

  const buf = await page.screenshot({ type: 'png', fullPage: false });
  await writeFile(path.join(OUT, 'los-3-toboganes.png'), buf);
  await ctx.close();
  console.log('  saved los-3-toboganes.png');
}

// ── 1. QuestDay ───────────────────────────────────────────────────────────────

if (want('questday')) {
  console.log('Capturing QuestDay…');
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const page = await ctx.newPage();

  await page.goto('https://playquestday.com', { waitUntil: 'networkidle', timeout: 60_000 });

  // Wait for fonts and any CSS animations to settle
  await page.waitForTimeout(2_000);

  // Dismiss any cookie/consent overlays by looking for common selectors and
  // pressing Escape — harmless if none are present
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  const buf = await page.screenshot({ type: 'png', fullPage: false, clip: { x: 0, y: 0, width: 1440, height: 900 } });
  await writeFile(path.join(OUT, 'questday.png'), buf);
  await ctx.close();
  console.log('  saved questday.png');
}

// ── 2. SakurAI ────────────────────────────────────────────────────────────────

if (want('sakurai')) {
  console.log('Capturing SakurAI…');
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const page = await ctx.newPage();

  await page.goto('https://www.getsakurai.com', { waitUntil: 'networkidle', timeout: 60_000 });

  // The site uses scroll-triggered reveals; give the hero time to render fully
  await page.waitForTimeout(3_000);

  // Dismiss any overlays
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  const buf = await page.screenshot({ type: 'png', fullPage: false, clip: { x: 0, y: 0, width: 1440, height: 900 } });
  await writeFile(path.join(OUT, 'sakurai.png'), buf);
  await ctx.close();
  console.log('  saved sakurai.png');
}

// ── 3. Rally Voley ────────────────────────────────────────────────────────────

const rallyDir = process.env.RALLY_VOLEY_DIR;
if (!rallyDir) console.log('Rally Voley skipped (set RALLY_VOLEY_DIR to its checkout)');
let devServer: ChildProcess | null = null;
if (rallyDir) try {
  console.log('Capturing Rally Voley…');

  // Start the dev server
  devServer = spawn('npm', ['run', 'dev'], {
    cwd: rallyDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });

  devServer.stdout?.on('data', (d: Buffer) => process.stdout.write(`[rally-dev] ${d}`));
  devServer.stderr?.on('data', (d: Buffer) => process.stderr.write(`[rally-dev:err] ${d}`));

  await waitForServer('http://localhost:3000', 90_000);
  console.log('  dev server ready');

  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const page = await ctx.newPage();

  await page.goto('http://localhost:3000', { waitUntil: 'networkidle', timeout: 30_000 });
  // Wait for Dexie/IndexedDB to initialise and the empty state to render
  await page.waitForTimeout(2_000);

  // Click the demo button (shows in the empty-state card)
  const demoBtn = page.getByTestId('demo-btn');
  await demoBtn.waitFor({ state: 'visible', timeout: 15_000 });
  await demoBtn.click();

  // Wait for navigation to the report page (/informe?partido=…)
  await page.waitForURL(/\/informe/, { timeout: 15_000 });
  await page.waitForTimeout(2_000); // let animations settle

  const buf = await page.screenshot({ type: 'png', fullPage: false, clip: { x: 0, y: 0, width: 1440, height: 900 } });
  await writeFile(path.join(OUT, 'rally-voley.png'), buf);
  await ctx.close();
  console.log('  saved rally-voley.png');
} finally {
  if (devServer) {
    devServer.kill('SIGTERM');
    // Give it a moment to exit cleanly
    await new Promise((r) => setTimeout(r, 1_500));
    console.log('  dev server stopped');
  }
}

await browser.close();
console.log('All captures done. Run: npm run images');
