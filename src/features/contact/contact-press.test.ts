import { describe, expect, it } from 'vitest';
import { scramble } from '@/content/scramble';
import { CONTACT_SCRIPT } from './ContactPress';

/** Runs the inline script against a stand-in page and presses a button with these attributes. */
function press(attributes: Record<string, string>) {
  let listener: (e: unknown) => void = () => {};
  const link = { href: '', rel: '', pressed: 0, click() { this.pressed++; } };
  new Function('addEventListener', 'document', CONTACT_SCRIPT)((_: string, f: typeof listener) => (listener = f), { createElement: () => link });
  const button = { getAttribute: (name: string) => attributes[name] ?? null };
  listener({ target: { closest: () => ('data-contact' in attributes ? button : null) } });
  return link;
}

describe('the contact press (inline script)', () => {
  const to = scramble('https://wa.me/34000111222');
  it('unscrambles as content/scramble.ts scrambles, and adds the message', () => {
    expect(press({ 'data-contact': to, 'data-contact-rest': '?text=Hola' })).toMatchObject({ href: 'https://wa.me/34000111222?text=Hola', pressed: 1 });
    expect(press({ 'data-contact': to })).toMatchObject({ href: 'https://wa.me/34000111222', pressed: 1 });
  });
  it('leaves a disabled button and everything else alone', () => {
    expect(press({ 'data-contact': to, 'aria-disabled': 'true' }).pressed).toBe(0);
    expect(press({}).pressed).toBe(0);
  });
});
