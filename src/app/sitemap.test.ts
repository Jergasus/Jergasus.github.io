import { describe, expect, it } from 'vitest';
import { SITE_URL } from '@/content/site';
import sitemap from './sitemap';

describe('sitemap', () => {
  it('lists the page in its three languages and nothing else', () => {
    const entries = sitemap();
    expect(entries.map((e) => e.url)).toEqual([`${SITE_URL}/`, `${SITE_URL}/ca/`, `${SITE_URL}/en/`]);
    for (const e of entries) expect(Object.keys(e.alternates?.languages ?? {})).toEqual(['es', 'ca', 'en']);
  });
});
