import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// Collects every request a page makes while it loads (preloads, fonts, chunks,
// prefetches) and returns the URLs that leave the site's own origin.
async function requestsOnLoad(page: Page, path: string, status: number) {
  const urls: string[] = [];
  page.on('request', (request) => urls.push(request.url()));
  const response = await page.goto(path, { waitUntil: 'networkidle' });
  // A 404 where a page should be would pass vacuously; the real page must load (and the 404 page be the 404).
  expect(response!.status()).toBe(status);
  return urls;
}

/**
 * Every page the build exports (Task 6d, item 19: it covered 3 of them): each `index.html` under out/ as its route,
 * all locales, the work lists, the case pages and the home; the not-found page is reached as a missing route.
 */
function exportedRoutes(): string[] {
  const out = join(process.cwd(), 'out');
  const routes: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!['_next', '404', '_not-found'].includes(entry.name)) walk(join(dir, entry.name));
      } else if (entry.name === 'index.html') {
        const rel = relative(out, dir).split(sep).join('/');
        routes.push(rel ? `/${rel}/` : '/');
      }
    }
  };
  walk(out);
  return routes.sort();
}

const ROUTES = exportedRoutes();

test.describe('no third-party requests on load', () => {
  test('every exported page is covered', () => {
    // the home, the work list and five case pages, in three locales
    expect(ROUTES.length).toBeGreaterThanOrEqual(21);
  });
  for (const path of ROUTES) {
    test(path, async ({ page, baseURL }) => {
      const origin = new URL(baseURL!).origin;
      const urls = await requestsOnLoad(page, path, 200);
      expect(urls.filter((url) => new URL(url).origin !== origin)).toEqual([]);
    });
  }
  test('the not-found page', async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const urls = await requestsOnLoad(page, '/no-such-page/', 404);
    expect(urls.filter((url) => new URL(url).origin !== origin)).toEqual([]);
  });
});

test('fonts are self-hosted woff2', async ({ page, baseURL }) => {
  const fonts: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'font') fonts.push(request.url());
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  // The display, text and mono faces.
  expect(fonts.length).toBeGreaterThanOrEqual(2);
  for (const url of fonts) {
    expect(new URL(url).origin).toBe(new URL(baseURL!).origin);
    expect(new URL(url).pathname).toMatch(/\.woff2$/);
  }
});
