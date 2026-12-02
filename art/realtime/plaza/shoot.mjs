// Screenshots of the real-time plaza next to the Cycles hand-off frame (Task 4b side-by-side).
//   node art/realtime/plaza/shoot.mjs <out-dir> [fmt=webp]
// Serves art/realtime/ on :4190 for the run only, shoots the prototype at the hand-off camera
// (390 x 844, 1440 x 900) and at the hub's pan bounds (both layouts), then lays each
// Cycles still (<out-dir>/04-plaza.cycles.<w>.png) beside its real-time twin, labelled.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? '.');
const fmt = process.argv[3] ?? 'ktx2';
// playwright comes from the main checkout's node_modules (worktrees have none)
const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: here }).toString().trim();
const { chromium } = await import(join(dirname(common), 'node_modules', 'playwright', 'index.mjs'));

const PORT = 4190;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', join(here, '..')], {
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 800));

// pans at the hub's bounds for this plaza (main.js computes them like hub.ts hubPanBounds); extra
// shots at the along-axis extremes (head, back) for the report
const shots = [];
for (const [w, h, layout] of [[1440, 900, 'desktop'], [390, 844, 'mobile']]) {
  shots.push({ file: `04-plaza.realtime.${w}.png`, w, h, layout, q: '' });
  for (const at of ['left', 'right', 'head', 'back']) shots.push({ file: `04-plaza.realtime.pan-${at}.${w}.png`, w, h, layout, q: `&at=${at}` });
}
const extra = process.argv[4] ?? '';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const stats = {};
try {
  for (const s of shots) {
    const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 1 });
    page.on('console', (m) => m.type() === 'error' && console.error(s.file, m.text()));
    page.on('pageerror', (e) => console.error(s.file, e.message));
    await page.goto(`http://127.0.0.1:${PORT}/plaza/index.html?layout=${s.layout}&fmt=${fmt}&still=1${s.q}${extra}`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(out, s.file) });
    stats[s.file] = await page.evaluate(() => window.__stats);
    await page.close();
  }
  // compare: Cycles left, real time right, labelled
  const b64 = (f) => `data:image/png;base64,${readFileSync(join(out, f)).toString('base64')}`;
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const gap = 16, top = 40;
    const page = await browser.newPage({ viewport: { width: w * 2 + gap * 3, height: h + top + gap }, deviceScaleFactor: 1 });
    await page.setContent(`<body style="margin:0;background:#141414;font:600 18px system-ui;color:#eee">
      <div style="display:flex;gap:${gap}px;padding:0 ${gap}px">
        ${[['Cycles (hand-off frame)', `04-plaza.cycles.${w}.png`], [`Real time (three 0.187, ${fmt})`, `04-plaza.realtime.${w}.png`]]
          .map(([t, f]) => `<figure style="margin:0"><figcaption style="height:${top}px;line-height:${top}px">${t}</figcaption>
            <img src="${b64(f)}" width="${w}" height="${h}" style="display:block"></figure>`).join('')}
      </div></body>`);
    await page.screenshot({ path: join(out, `compare.${w}.png`) });
    await page.close();
  }
} finally {
  await browser.close();
  server.kill();
}
writeFileSync(join(out, 'realtime-stats.json'), JSON.stringify(stats, null, 1));
console.log(JSON.stringify(stats, null, 1));
