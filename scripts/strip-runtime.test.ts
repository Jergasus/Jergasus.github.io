import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GOOGLE, notListed, onlyForNext, PAGES, stripRuntime } from './strip-runtime';

// What `next build` writes into an exported page (seen in an exported page, Next 16.3): the polyfills for old
// browsers, the runtime as async scripts with their preloads, and the RSC payload, which repeats the whole page.
const NEXT = [
  '<link rel="preload" as="script" fetchPriority="low" href="/_next/static/chunks/webpack-1.js"/>',
  '<script src="/_next/static/chunks/0cz1d0mv5g_q7.js" noModule=""></script>',
  '<script src="/_next/static/chunks/11jq0c2_zavac.js" async=""></script>',
  '<script>(self.__next_f=self.__next_f||[]).push([0])</script>',
  '<script>self.__next_f.push([1,"1:\\"$Sreact.fragment\\"\\n2:I[39756,[]]\\u003c/script\\u003e"])</script>',
  '<script>self.__next_f.push([1,"3:[\\"$\\",\\"main\\"]"])</script>',
];
const OURS = [
  '<script>document.documentElement.classList.add(\'js\')</script>',
  '<script type="module" src="/caida/motor/main-AB12.js"></script>',
  '<link rel="preload" href="/caida/fuentes/italiana-latin-400-normal.woff2" as="font" crossorigin="" type="font/woff2"/>',
];
const page = (head: string[], body: string[]) =>
  `<!DOCTYPE html><html lang="es"><head>${head.join('')}</head><body><main><h1>Jesús García</h1></main>${body.join('')}</body></html>`;

describe('stripRuntime', () => {
  it("takes out Next's scripts, their preloads and the RSC payload", () => {
    const out = stripRuntime(page([NEXT[0], OURS[0], OURS[2]], [NEXT[1], NEXT[2], NEXT[3], NEXT[4], NEXT[5], OURS[1]]));
    for (const tag of NEXT) expect(out).not.toContain(tag);
    expect(out).not.toContain('/_next/static/chunks/');
    expect(out).not.toContain('__next_f');
  });

  it("leaves the page's own scripts, preloads and markup as they are", () => {
    const out = stripRuntime(page([NEXT[0], OURS[0], OURS[2]], [NEXT[2], NEXT[3], NEXT[4], OURS[1]]));
    for (const tag of OURS) expect(out).toContain(tag);
    expect(out).toContain('<main><h1>Jesús García</h1></main>');
  });

  it('fails when it finds nothing of Next to take out (Next changed what it writes, or the page was stripped already)', () => {
    expect(() => stripRuntime(page([OURS[0]], [OURS[1]]))).toThrow(/strip-runtime/);
  });

  it.each([
    ['the scripts', '<script src="/_next/static/chunks/a.js"\n></script >'],
    ['the payload', '<script nonce="">self.__next_f.push([1,"x"])</script>'],
  ])('fails when Next writes %s another way, though the rest is taken out', (_, tag) => {
    expect(() => stripRuntime(page([NEXT[0]], [NEXT[2], NEXT[4], tag]))).toThrow(/still in the page/);
  });
});

describe('the files that only Next asks for', () => {
  it('its chunks and the text payloads go; the site stays', () => {
    for (const f of ['_next/static/chunks/a.js', 'index.txt', 'ca/index.txt', '__next._tree.txt', '_not-found/index.html']) expect(onlyForNext(f), f).toBe(true);
    for (const f of ['robots.txt', 'caida/fuentes/OFL-jost.txt', 'index.html', 'caida/motor/main-A.js', 'sitemap.xml', 'og/es.jpg', '404.html']) expect(onlyForNext(f), f).toBe(false);
  });
});

describe('the pages of the export', () => {
  it('stops at one nobody listed, and lets through the four pages and the file of Google Search Console', () => {
    expect(notListed([...PAGES, GOOGLE, '404/index.html', '_not-found/index.html', 'og/es.jpg'])).toEqual([]);
    expect(notListed(['prueba.html', 'google0000000000000000.html'])).toEqual(['prueba.html', 'google0000000000000000.html']);
  });

  it('the file of Google Search Console is there, as Google gave it', () => {
    expect(readFileSync(`public/${GOOGLE}`, 'utf8')).toBe(`google-site-verification: ${GOOGLE}`);
  });
});
