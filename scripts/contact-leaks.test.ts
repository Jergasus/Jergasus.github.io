import { describe, expect, it } from 'vitest';
import { contactAddresses } from '../src/content/private-contact';
import { FAKE_CONTACT, leakFinder } from './contact-leaks';

const find = leakFinder(FAKE_CONTACT);
const { email } = FAKE_CONTACT;

describe('leakFinder', () => {
  it.each([
    ['the phone', 'https://wa.me/34000111222?text=Hola'],
    ['the phone', '+34 000 11 12 22'],
    ['the phone', '000-111-222'],
    ['the phone', `"${btoa('x34000111222')}"`],
    ['the phone', '222111000'],
    ['the email', `<a href="mailto:${email}">`],
    ['the email', email.replace('@', '&#64;')],
    ['the email', email.replace('@', '%40')],
    ['the email', email.replace('@', ' [at] ')],
    ['the email', [...email].map((c) => `&#${c.charCodeAt(0)};`).join('')],
    ['the email', btoa(email)],
  ])('finds %s in %s', (what, text) => expect(find(text)).toEqual([what]));

  it('lets the scrambled addresses and ordinary text through', () => {
    const { whatsapp, email: mail } = contactAddresses({ CONTACT_PHONE: FAKE_CONTACT.phone, CONTACT_EMAIL: email });
    expect(find(`<button data-contact="${whatsapp}"></button><button data-contact="${mail}"></button> to someone, 2026-12-22 00:11`)).toEqual([]);
  });
});
