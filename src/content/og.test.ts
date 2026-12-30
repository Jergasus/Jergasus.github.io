import { statSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { routing } from '@/i18n/routing';

describe('what a shared link shows', () => {
  it.each(routing.locales)('%s: a 1200 x 630 JPG under 300 kB', async (locale) => {
    const file = `public/og/${locale}.jpg`;
    expect(statSync(file).size).toBeLessThanOrEqual(300 * 1024);
    expect(await sharp(file).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
  });
});
