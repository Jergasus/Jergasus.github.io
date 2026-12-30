import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { FAKE_CONTACT, leakFinder } from '../scripts/contact-leaks';
import { delata, muestras } from './datos-personales';
import { expect, test } from './fixtures';

// Nothing of the private repos may reach the site: the whole export is scanned. Project names in public URLs
// (/work/questday/) are fine; repo identifiers are not.
const OUT = join(process.cwd(), 'out');
const TEXT_FILE = /\.(html|js|txt|json|xml|css|map|webmanifest)$/;

function textFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return textFiles(path);
    return TEXT_FILE.test(entry.name) ? [path] : [];
  });
}

// JV Tournaments lives at its worker address until it has a domain of its own (owner, 2026-12-21): that exact address
// is let through; any other worker address (Rally Voley's, above all) still fails.
const WORKER_URL = /(?<!\/\/jv-tournaments\.questday)\.workers\.dev\b/i;

const LEAKS: [label: string, pattern: RegExp][] = [
  ['a branch name', /milestone/i],
  ['a branch field', /\bbranch["']?\s*:\s*["'`]/],
  ['a repo object', /\brepo["']?\s*:\s*\{/],
  ['a repo owner field', /\bowner["']?\s*:\s*["'`]Jergasus/],
  ['a private repo path', /Jergasus\/(questday|SakurAI|rally-voley|Yokaido)\b/i],
  ['the GitHub API', /api\.github\.com/],
  ['a Cloudflare Worker URL (Rally Voley’s)', WORKER_URL],
];

test('the worker rule lets through JV Tournaments’ exact address and nothing else', () => {
  expect(WORKER_URL.test('https://jv-tournaments.questday.workers.dev')).toBe(false);
  expect(WORKER_URL.test('https://rally-voley.questday.workers.dev')).toBe(true);
  expect(WORKER_URL.test('https://x-jv-tournaments.questday.workers.dev')).toBe(true);
  expect(WORKER_URL.test('https://jv-tournaments.questday.workers.dev/ https://other.questday.workers.dev')).toBe(true);
});

test('the build output carries no repo or branch identifiers', () => {
  const files = textFiles(OUT);
  // A scan of nothing would pass vacuously.
  expect(files.some((file) => file.endsWith('index.html'))).toBe(true);
  expect(files.some((file) => /\/caida\/motor\/main-\w+\.js$/.test(file))).toBe(true);

  const found = files.flatMap((file) => {
    const text = readFileSync(file, 'utf8');
    return LEAKS.filter(([, pattern]) => pattern.test(text)).map(
      ([label]) => `${relative(OUT, file)}: ${label}`,
    );
  });
  expect(found).toEqual([]);
});

// The owner's phone and email are nowhere in the clear (owner, 2026-12-22). The tests' build carries made-up ones; the
// real build looks for the real ones by itself (scripts/check-contact.ts).
test('the build output carries neither the phone nor the email', () => {
  const find = leakFinder(FAKE_CONTACT);
  expect(textFiles(OUT).flatMap((file) => find(readFileSync(file, 'utf8')).map((what) => `${relative(OUT, file)}: ${what}`))).toEqual([]);
});

test('nor written in any of the ways one could look for', async ({ page }) => {
  for (const [forma, texto] of muestras) expect(delata(texto), forma).not.toEqual([]);
  expect(textFiles(OUT).flatMap((file) => delata(readFileSync(file, 'utf8')).map((what) => `${relative(OUT, file)}: ${what}`))).toEqual([]);
  await page.goto('/');
  expect(delata(await page.content())).toEqual([]);
});
