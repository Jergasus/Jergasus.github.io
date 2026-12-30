/**
 * The page's engine (src/features/caida/motor), bundled apart from Next: the page carries none of Next's runtime
 * (scripts/strip-runtime.ts), only this ES module. Its name carries a hash, so it can be cached for good; manifest.json
 * says which file it is, and the page reads it when it is rendered (src/features/caida/manifiesto.ts).
 *
 *   tsx scripts/build-motor.ts     into public/caida/motor/, before `next build` (npm run build does it)
 *
 * NEXT_PUBLIC_E2E=1 builds the test hooks in (window.__caida); without it they are left out of the bundle.
 */
import { build } from 'esbuild';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
/** Where the page asks for the engine. */
export const MOTOR_URL = '/caida/motor';
/** The browsers the page supports (Next 16's defaults). */
const TARGET = ['safari16.4', 'chrome111', 'firefox111'];

export async function buildMotor(o: { outdir: string; e2e: boolean }): Promise<{ main: string }> {
  rmSync(o.outdir, { recursive: true, force: true });
  mkdirSync(o.outdir, { recursive: true });
  const { metafile } = await build({
    entryPoints: { main: join(ROOT, 'src/features/caida/motor/pagina.ts') },
    bundle: true, minify: true, format: 'esm', target: TARGET,
    entryNames: '[name]-[hash]', outdir: o.outdir, metafile: true, legalComments: 'none', logLevel: 'warning',
    define: { 'process.env.NEXT_PUBLIC_E2E': JSON.stringify(o.e2e ? '1' : '0') },
  });
  const main = `${MOTOR_URL}/${basename(Object.keys(metafile.outputs)[0])}`;
  writeFileSync(join(o.outdir, 'manifest.json'), JSON.stringify({ main }));
  return { main };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const e2e = process.env.NEXT_PUBLIC_E2E === '1';
  const { main } = await buildMotor({ outdir: join(ROOT, 'public/caida/motor'), e2e });
  console.log(`  build-motor: ${main} (e2e: ${e2e})`);
}
