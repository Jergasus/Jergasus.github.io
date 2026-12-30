import { scramble } from './scramble';

/*
 * The owner's phone and email: read from the environment, only while the site is built (CONTACT_PHONE and CONTACT_EMAIL:
 * repository secrets on GitHub, .env.local on a computer). This repo is public, so they are never written in it, and
 * the pages carry them scrambled. Import it from server components only.
 */
export interface PrivateContact {
  /** Digits only, with the country's, as wa.me takes it. */
  phone: string;
  email: string;
}

type Env = Record<string, string | undefined>;

/** Both, checked. What is wrong is said without showing the value: a build's log is public. */
export function readContact(env: Env): PrivateContact {
  const digits = (env.CONTACT_PHONE ?? '').replace(/\D/g, '');
  // a Spanish number as it is usually written, without its 34
  const phone = digits.length === 9 ? `34${digits}` : digits;
  const email = (env.CONTACT_EMAIL ?? '').trim();
  const wrong = [
    ...(/^\d{10,15}$/.test(phone) ? [] : ['CONTACT_PHONE']),
    ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? [] : ['CONTACT_EMAIL']),
  ];
  if (wrong.length) throw new Error(`Contact data missing or not valid: ${wrong.join(' and ')}. Set it in .env.local, or in the repository's secrets on GitHub (README, "Contact data").`);
  return { phone, email };
}

/** The two addresses, scrambled, as the pages carry them. */
export function contactAddresses(env: Env = process.env): { whatsapp: string; email: string } {
  const { phone, email } = readContact(env);
  return { whatsapp: scramble(`https://wa.me/${phone}`), email: scramble(`mailto:${email}`) };
}
