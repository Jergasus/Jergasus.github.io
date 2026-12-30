/*
 * The contact addresses travel scrambled inside the page (owner, 2026-12-22): whoever reads or crawls it finds neither
 * the phone nor the email written anywhere. It is not a secret: a press puts the address together (features/contact/
 * ContactPress.tsx). ASCII only: both are URLs, already escaped.
 */
const key = (i: number) => (i * 13 + 91) & 127;
const mix = (text: string) => [...text].map((c, i) => String.fromCharCode(c.charCodeAt(0) ^ key(i))).join('');

export const scramble = (text: string) => btoa(mix(text));
export const unscramble = (scrambled: string) => mix(atob(scrambled));
