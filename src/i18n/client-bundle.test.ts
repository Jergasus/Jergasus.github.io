import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * No i18n runtime in the browser (task 6a fix round 1, the LCP): every string is translated on the server and
 * handed to client components as props, so next-intl's client (about 14 KB gzip) never ships, nor its provider's
 * messages in the RSC payload.
 */
const SRC = fileURLToPath(new URL('..', import.meta.url));

function clientComponents(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return clientComponents(path);
    if (!/\.tsx?$/.test(entry.name)) return [];
    return /^\s*['"]use client['"]/.test(readFileSync(path, 'utf8')) ? [path] : [];
  });
}

describe('the client bundle', () => {
  it('no client component imports next-intl', () => {
    const files = clientComponents(SRC);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(readFileSync(file, 'utf8'), file).not.toMatch(/from ['"]next-intl['"]/);
  });

  it('no layout hands messages to a client provider', () => {
    const app = join(SRC, 'app');
    const layouts = readdirSync(app, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /layout\.tsx$|not-found\.tsx$/.test(e.name));
    expect(layouts.length).toBeGreaterThan(0);
    for (const e of layouts) expect(readFileSync(join(e.parentPath, e.name), 'utf8')).not.toMatch(/NextIntlClientProvider/);
  });
});
