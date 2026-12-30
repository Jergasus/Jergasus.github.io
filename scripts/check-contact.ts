/**
 * The last step of `npm run build`: reads every text file of out/, and of the repo, for the owner's phone and email,
 * and fails if one of them is written there, so it is never published. On GitHub the site keeps its last version.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readContact } from '../src/content/private-contact';
import { FAKE_CONTACT, leakFinder } from './contact-leaks';

const TEXT = /\.(html|js|mjs|cjs|ts|tsx|jsx|css|json|md|txt|xml|svg|map|webmanifest|ya?ml|py|sh)$/;
// the same data the build has just read (Next loads this file by itself)
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const contact = readContact(process.env);
const find = leakFinder(contact);

const built = readdirSync('out', { recursive: true, encoding: 'utf8' }).map((file) => join('out', file));
// the made-up data of the tests is written in the repo, on purpose
const repo = contact.phone === FAKE_CONTACT.phone ? [] : execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter((file) => existsSync(file));
const files = [...built, ...repo].filter((file) => TEXT.test(file));
if (!files.some((file) => file.endsWith('index.html'))) throw new Error('check-contact: out/ holds no pages');

const leaks = files.flatMap((file) => find(readFileSync(file, 'utf8')).map((what) => `  ${file}: ${what}`));
if (leaks.length) {
  console.error(`check-contact: contact data written in the clear:\n${leaks.join('\n')}`);
  process.exit(1);
}
console.log(`  check-contact: ${files.length} files, neither the phone nor the email in them`);
