import { FAKE_CONTACT as contact } from '../scripts/contact-leaks';

/*
 * The owner's phone and email may not be written anywhere in the page (owner, 2026-12-22). The tests'
 * build carries made-up ones (playwright.config.ts), and those are what is looked for.
 */
const cifras = contact.phone.slice(-9);
const [buzon, dominio] = contact.email.split('@');
const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The nine digits with anything short between them (spaces, dots, dashes, entities, tags), and the mailbox. */
const TELEFONO = new RegExp([...cifras].join('(?:[\\s.\\-()/_]|%20|&nbsp;|&#160;|<[^>]{0,40}>){0,3}'));
const CORREO = new RegExp(`${literal(buzon)}|${literal(dominio)}`, 'i');
const alReves = (s: string) => [...s].reverse().join('');

const directo = (texto: string): string[] => [
  ...(TELEFONO.test(texto) ? ['the phone'] : []),
  ...(CORREO.test(texto) ? ['the email'] : []),
];

/** What of the owner's a text gives away: as it is, escaped, backwards or in base64. */
export function delata(texto: string): string[] {
  const sinEscapes = texto
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/\\u([0-9a-f]{4})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\x([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/%([2-7][0-9a-f])/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  const base64 = [...texto.matchAll(/[A-Za-z0-9+/]{12,}/g)].flatMap(([t]) =>
    [0, 1, 2, 3].map((i) => Buffer.from(t.slice(i), 'base64').toString('latin1')),
  );
  return [...new Set([texto, sinEscapes, alReves(texto), ...base64].flatMap(directo))];
}

/** Ways of writing them that `delata` has to catch: the scan's own check. */
export const muestras: [forma: string, texto: string][] = [
  ['the number in a link', `https://wa.me/34${cifras}?text=Hola`],
  ['the number spaced', `+34 ${cifras.slice(0, 3)} ${cifras.slice(3, 6)} ${cifras.slice(6)}`],
  ['the number in base64', `"${btoa(`x34${cifras}`)}"`],
  ['the number backwards', alReves(cifras)],
  ['the email', `<a href="mailto:${contact.email}">`],
  ['the email with its @ as an entity', contact.email.replace('@', '&#64;')],
  ['the email as entities', [...contact.email].map((c) => `&#${c.charCodeAt(0)};`).join('')],
  ['the email in base64', btoa(contact.email)],
];
