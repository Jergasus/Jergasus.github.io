import { describe, expect, it } from 'vitest';
import { paradaDe } from '@/features/caida/recorrido';
import { oldLinks, redirectPage } from './old-links';

describe('the old addresses', () => {
  const links = oldLinks();
  it('are all there: the list and the cases in three languages, and the samurai page', () => {
    expect(Object.keys(links)).toHaveLength(1 + 3 * 6);
    expect(links).toMatchObject({ '/galeria/': '/', '/trabajos/': '/#mis-webs', '/ca/treballs/': '/ca/#mis-webs', '/en/work/': '/en/#mis-webs' });
  });
  it('each one leads to a stop that exists, in its own language', () => {
    for (const [from, to] of Object.entries(links)) {
      expect(paradaDe(new URL(to, 'https://x').hash), from).toBeGreaterThanOrEqual(0);
      expect(to.match(/^\/(ca|en)\//)?.[1], from).toBe(from.match(/^\/(ca|en)\//)?.[1]);
    }
    expect(links['/ca/work/sakurai/']).toBe('/ca/#sakurai');
    expect(links['/work/rally-voley/']).toBe('/#mis-webs');
  });
  it('a web that is withdrawn leads to the others', () => {
    expect(oldLinks(['sakurai'])['/work/le-tigre-cakes/']).toBe('/#mis-webs');
  });
  it('lead on with and without JavaScript, and stay out of search while the site does', () => {
    const page = redirectPage('/en/#sakurai', 'https://x.test', true);
    expect(page).toContain('<html lang="en">');
    expect(page).toContain('url=/en/#sakurai');
    expect(page).toContain('location.replace("/en/#sakurai")');
    expect(page).toContain('rel="canonical" href="https://x.test/en/"');
    expect(page).toContain('noindex');
    expect(redirectPage('/', 'https://x.test', false)).not.toContain('noindex');
  });
});
