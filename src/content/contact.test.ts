import { describe, expect, it } from 'vitest';
import { contact, mailtoRest, whatsappRest } from './contact';

describe('contact', () => {
  it('exposes the Instagram profile and handle', () => {
    expect(contact.instagram).toBe('https://www.instagram.com/_.jergasus._/');
    expect(contact.instagramHandle).toBe('_.jergasus._');
  });

  it('linkedin is a profile address whose name decodes', () => {
    expect(decodeURIComponent(new URL(contact.linkedin).pathname)).toMatch(/^\/in\/jesús-josé-garcía-ayala-/);
  });

  it('holds the public profiles and nothing else', () => {
    expect(Object.keys(contact).sort()).toEqual(['github', 'instagram', 'instagramHandle', 'linkedin']);
  });

  it('encodes the message, the subject and the body', () => {
    expect(whatsappRest('Hola Jesús')).toBe('?text=Hola%20Jes%C3%BAs');
    expect(mailtoRest('Hola', 'a b&c')).toBe('?subject=Hola&body=a%20b%26c');
  });
});
