import type { PrivateContact } from '../src/content/private-contact';

/** Made-up contact data for the tests' build: no Spanish phone starts with 0, and example.com is reserved. */
export const FAKE_CONTACT: PrivateContact = { phone: '34000111222', email: 'someone@example.com' };

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const backwards = (s: string) => [...s].reverse().join('');

/**
 * Reads texts for the owner's phone or email, which may not be written in any page nor in this public repo (owner,
 * 2026-12-22): as they are, spaced, escaped, backwards or in base64. It says which of the two, never the value.
 */
export function leakFinder({ phone, email }: PrivateContact): (text: string) => string[] {
  // the last nine digits, with anything short between them (spaces, dots, dashes, entities, tags)
  const digits = new RegExp([...phone.slice(-9)].join('(?:[\\s.\\-()/_]|%20|&nbsp;|&#160;|<[^>]{0,40}>){0,3}'));
  const mailbox = new RegExp(`(?<![\\w.])${literal(email.split('@')[0])}\\s*(?:@|[([]\\s*(?:at|arroba)\\s*[)\\]])`, 'i');
  const plain = (text: string) => [...(digits.test(text) ? ['the phone'] : []), ...(mailbox.test(text) ? ['the email'] : [])];
  return (text) => {
    const code = (n: string, base: number) => String.fromCharCode(parseInt(n, base));
    const unescaped = text
      .replace(/&#x([0-9a-f]{1,4});/gi, (_, h: string) => code(h, 16))
      .replace(/&#(\d{1,5});/g, (_, n: string) => code(n, 10))
      .replace(/\\u([0-9a-f]{4})/gi, (_, h: string) => code(h, 16))
      .replace(/\\x([0-9a-f]{2})/gi, (_, h: string) => code(h, 16))
      .replace(/%([2-7][0-9a-f])/gi, (_, h: string) => code(h, 16));
    const base64 = [...text.matchAll(/[A-Za-z0-9+/]{12,}/g)].flatMap(([t]) => [0, 1, 2, 3].map((i) => Buffer.from(t.slice(i), 'base64').toString('latin1')));
    return [...new Set([text, unescaped, backwards(text), ...base64].flatMap(plain))];
  };
}
