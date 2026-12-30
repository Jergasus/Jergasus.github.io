/** After `next build`: writes a page into out/ at every address the site had before (src/content/old-links.ts). */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isNoindex } from '../src/content/indexing';
import { oldLinks, redirectPage } from '../src/content/old-links';
import { SITE_URL } from '../src/content/site';

const links = Object.entries(oldLinks());
for (const [from, to] of links) {
  const file = join('out', from, 'index.html');
  if (existsSync(file)) throw new Error(`old-links: ${file} is a page of the site`);
  mkdirSync(join('out', from), { recursive: true });
  writeFileSync(file, redirectPage(to, SITE_URL, isNoindex()));
}
console.log(`  old-links: ${links.length} old addresses lead to where their page is now`);
