/**
 * After `next build`: the pages go out without Next's runtime.
 *
 * Run by `npm run build`, after `next build`:  tsx scripts/strip-runtime.ts
 *
 * They are static HTML that React renders on the server, and their motion is a script of its own
 * (src/features/caida/motor, bundled by scripts/build-motor.ts). Next still writes its runtime into them: about 150 kB
 * gzip of scripts, and the RSC payload (self.__next_f), which repeats the whole page inside it. Booting it would also
 * hydrate the page over what the engine has already changed. This takes all of it out, and then the files in
 * out/_next that no page asks for.
 *
 * It fails the build when it finds nothing to take out or something is left, so a Next update that writes its runtime
 * another way cannot slip it back in silently (e2e/base.spec.ts checks the served page too).
 */
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The pages that go out without the runtime, under out/. */
export const PAGES = ['index.html', 'ca/index.html', 'en/index.html', '404.html'] as const;
/** Google Search Console's proof that the site is his, in public/. It stays for good: without it Google forgets him. */
export const GOOGLE = 'google19791a97193aa14c.html';

const NEXT_SCRIPT = /<script\b[^>]*\bsrc="\/_next\/[^"]*"[^>]*><\/script>/g;
const SCRIPT_PRELOAD = /<link\b[^>]*\brel="preload"[^>]*\bas="script"[^>]*\/?>/g;
// the payload's own text escapes "<" (Next writes \u003c), so the first </script> after it is its own
const RSC_PAYLOAD = /<script>(?:\(self\.__next_f=self\.__next_f\|\|\[\]\)|self\.__next_f)\.push\([\s\S]*?<\/script>/g;

/** The page with Next's scripts, their preloads and the RSC payload taken out. */
export function stripRuntime(html: string): string {
  const out = [NEXT_SCRIPT, SCRIPT_PRELOAD, RSC_PAYLOAD].reduce((page, pattern) => page.replace(pattern, ''), html);
  if (out === html) throw new Error("strip-runtime: no Next script or payload found (did Next change what it writes, or was the page stripped already?)");
  // a pattern that no longer fits what Next writes would leave a part of the runtime in
  const left = /\/_next\/static\/[^"'\s]*\.js|__next_f/.exec(out);
  if (left) throw new Error(`strip-runtime: "${left[0]}" is still in the page (did Next change what it writes?)`);
  return out;
}

/** Whether a file of the export is only for Next's runtime: its chunks, and each page's payload as a text file. */
export const onlyForNext = (file: string) => /^_next\//.test(file) || (/\.txt$/.test(file) && file !== 'robots.txt' && !file.startsWith('caida/')) || /^_not-found\//.test(file);

/** The pages of the export that nobody expects. */
export const notListed = (files: readonly string[]) =>
  files.filter((f) => f.endsWith('.html') && !onlyForNext(f) && ![...PAGES, GOOGLE, '404/index.html'].includes(f));

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const out = join(process.cwd(), 'out');
  for (const page of PAGES) {
    const html = readFileSync(join(out, page), 'utf8'), stripped = stripRuntime(html);
    if (stripped.includes('/_next/')) throw new Error(`strip-runtime: out/${page} still asks for a file of Next's`);
    writeFileSync(join(out, page), stripped);
    console.log(`  strip-runtime: out/${page}, ${((html.length - stripped.length) / 1024).toFixed(1)} kB of Next's runtime out`);
  }
  const files = readdirSync(out, { recursive: true, encoding: 'utf8' });
  const other = notListed(files);
  if (other.length) throw new Error(`strip-runtime: pages nobody listed: ${other.join(', ')}`);
  for (const f of files) if (onlyForNext(f)) rmSync(join(out, f), { recursive: true, force: true });
  for (const d of ['_next', '_not-found', '404']) rmSync(join(out, d), { recursive: true, force: true });
}
