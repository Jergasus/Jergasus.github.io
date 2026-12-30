import { describe, expect, it } from 'vitest';
import { contactAddresses, readContact } from './private-contact';
import { unscramble } from './scramble';

// made up: the real ones are not in the repo
const env = { CONTACT_PHONE: '+34 000 11 12 22', CONTACT_EMAIL: ' someone@example.com ' };

describe('readContact', () => {
  it('takes the phone however it is written, with or without the 34', () => {
    expect(readContact(env)).toEqual({ phone: '34000111222', email: 'someone@example.com' });
    expect(readContact({ ...env, CONTACT_PHONE: '000-111-222' }).phone).toBe('34000111222');
  });

  it('stops the build when one is missing or wrong, names it and never shows it', () => {
    expect(() => readContact({})).toThrow(/CONTACT_PHONE and CONTACT_EMAIL/);
    // GitHub hands an unset secret over as an empty string
    expect(() => readContact({ ...env, CONTACT_PHONE: '' })).toThrow(/CONTACT_PHONE\./);
    expect(() => readContact({ ...env, CONTACT_EMAIL: 'not-an-email' })).toThrow(/^(?!.*not-an-email).*CONTACT_EMAIL\./);
    expect(() => readContact({ ...env, CONTACT_PHONE: '12345' })).toThrow(/^(?!.*12345)/);
  });
});

describe('contactAddresses', () => {
  it('are scrambled, and come back whole', () => {
    const { whatsapp, email } = contactAddresses(env);
    expect(unscramble(whatsapp)).toBe('https://wa.me/34000111222');
    expect(unscramble(email)).toBe('mailto:someone@example.com');
    for (const s of [whatsapp, email]) {
      expect(s).toMatch(/^[A-Za-z0-9+/]+=*$/);
      expect(atob(s)).not.toMatch(/wa\.me|111|mailto|example/);
    }
  });
});
