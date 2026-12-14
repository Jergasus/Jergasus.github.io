import { describe, expect, it } from 'vitest';
import { caseStudySlugs } from '@/content/projects';
import sitemap from './sitemap';

describe('sitemap', () => {
  const entries = sitemap();

  it('lists every case study in 3 locales plus the 3 home pages and the 3 work lists', () => {
    expect(entries).toHaveLength(caseStudySlugs.length * 3 + 3 + 3);
  });

  it('includes the work list in every locale, at its localized slug', () => {
    const urls = entries.map((entry) => entry.url);
    for (const path of ['/trabajos/', '/ca/treballs/', '/en/work/']) expect(urls.some((url) => url.endsWith(path)), path).toBe(true);
  });

  it('has no duplicate url', () => {
    expect(new Set(entries.map((entry) => entry.url)).size).toBe(entries.length);
  });

  it('includes the Los Tres Toboganes case page in every locale', () => {
    const urls = entries.map((entry) => entry.url);
    for (const path of ['/work/los-3-toboganes/', '/ca/work/los-3-toboganes/', '/en/work/los-3-toboganes/']) {
      expect(urls.some((url) => url.endsWith(path)), path).toBe(true);
    }
  });
});
