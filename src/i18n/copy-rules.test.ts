import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import es from '../../messages/es.json';
import ca from '../../messages/ca.json';
import en from '../../messages/en.json';
import { about } from '@/content/about';

// Content rules from the spec (§2 anti-goals, §3.2, §3.4) checked over every
// string in every messages file, so a copy edit cannot quietly break them.

type Entry = [path: string, value: string];

function entries(node: unknown, path = ''): Entry[] {
  if (typeof node === 'string') return [[path, node]];
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([key, value]) =>
      entries(value, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

// Spain Spanish addresses the reader as tú.
const FORMAL_ADDRESS = /\busted\b|\bvosotros\b/i;
// No em dash in any visible copy, in any locale.
const EM_DASH = /—/;
// Catalan and English write the curly apostrophe (’): l’idioma, I’d.
const STRAIGHT_APOSTROPHE = /[A-Za-zÀ-ÿ]'[A-Za-zÀ-ÿ]/;
// One ellipsis character everywhere (Personalizar…), never three dots.
const THREE_DOTS = /\.\.\./;

// Projects that must never be mentioned are listed in an untracked local file.
const __dir = dirname(fileURLToPath(import.meta.url));
const FORBIDDEN_TERMS_PATH = resolve(__dir, '../../content/forbidden-terms.local.txt');
const hasForbiddenTerms = existsSync(FORBIDDEN_TERMS_PATH);

function buildForbiddenPattern(filePath: string): RegExp {
  const lines = readFileSync(filePath, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  const alt = lines.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(alt, 'i');
}

const FORBIDDEN_PROJECT = hasForbiddenTerms ? buildForbiddenPattern(FORBIDDEN_TERMS_PATH) : null;

const forbiddenMentions = (messages: unknown, pattern: RegExp | null = FORBIDDEN_PROJECT) =>
  pattern ? entries(messages).filter(([, value]) => pattern.test(value)) : [];
const formalAddress = (messages: unknown) =>
  entries(messages).filter(([, value]) => FORMAL_ADDRESS.test(value));
const emDashes = (messages: unknown) => entries(messages).filter(([, value]) => EM_DASH.test(value));
const straightApostrophes = (messages: unknown) =>
  entries(messages).filter(([, value]) => STRAIGHT_APOSTROPHE.test(value));

const LOCALES = { es, ca, en };

describe('copy rules', () => {
  it('the guards catch what they guard', () => {
    // Test the forbidden-mentions matcher with neutral fake terms.
    const fakePattern = /acme corp/i;
    expect(forbiddenMentions({ work: { title: 'Acme Corp' } }, fakePattern)).toHaveLength(1);
    expect(forbiddenMentions({ work: { title: 'Different Studio' } }, fakePattern)).toHaveLength(0);
    expect(formalAddress({ hero: { lede: 'Si usted quiere una web' } })).toHaveLength(1);
    expect(formalAddress({ hero: { lede: 'Si quieres una web' } })).toHaveLength(0);
    expect(emDashes({ os: { help: 'ayuda — muestra esta ayuda' } })).toHaveLength(1);
    expect(emDashes({ os: { help: 'ayuda: muestra esta ayuda' } })).toHaveLength(0);
    expect(straightApostrophes({ menu: { heading: "Fons d'escriptori" } })).toHaveLength(1);
    expect(straightApostrophes({ menu: { heading: 'Fons d’escriptori' } })).toHaveLength(0);
    // Quotes around a word are not apostrophes.
    expect(straightApostrophes({ terminal: { hint: "Type 'help'" } })).toHaveLength(0);
  });

  it('no em dash in any locale', () => {
    for (const [locale, messages] of Object.entries(LOCALES)) {
      expect(emDashes(messages), locale).toEqual([]);
    }
  });

  it('catalan and english use the curly apostrophe', () => {
    expect(straightApostrophes(ca), 'ca').toEqual([]);
    expect(straightApostrophes(en), 'en').toEqual([]);
  });

  it('an ellipsis is one character in every locale', () => {
    for (const [locale, messages] of Object.entries(LOCALES)) {
      expect(entries(messages).filter(([, value]) => THREE_DOTS.test(value)), locale).toEqual([]);
    }
  });

  it.skipIf(!hasForbiddenTerms)('forbidden projects never mentioned', () => {
    for (const [locale, messages] of Object.entries(LOCALES)) {
      expect(forbiddenMentions(messages), locale).toEqual([]);
    }
  });

  it('spanish uses tú', () => {
    expect(formalAddress(es)).toEqual([]);
  });

  // The site never says how AI is used to build it, nor suggests that everything is made by one person or by hand
  // (owner, 2026-12-27), in any language.
  it('nothing about how the webs are made: neither AI nor by hand', () => {
    const banned = /la hago yo|(lo )?hago yo mismo|hecho a mano|sin plantillas|ni IA|el faig jo|ho faig jo|fet a mà|sense plantilles|build it myself|hand-?made|by hand|no templates?|without AI|no AI/i;
    for (const no of ['La hago yo, y hablas conmigo', 'Fet a mà', 'Sin plantillas ni IA', 'I build it myself']) expect(no).toMatch(banned);
    for (const [locale, messages] of Object.entries(LOCALES)) expect(entries([messages, about[locale as 'es']]).filter(([, v]) => banned.test(v)), locale).toEqual([]);
  });

  it('AI is named only as what SakurAI does and as part of his job at Zurich', () => {
    for (const [locale, messages] of Object.entries(LOCALES)) {
      expect(entries(messages).filter(([, v]) => /\b(IA|AI)\b/.test(v)).map(([p]) => p), locale).toEqual(['webs.sakurai']);
      expect(entries(about[locale as 'es']).filter(([, v]) => /\b(IA|AI)\b/.test(v)).map(([p]) => p), locale).toEqual(['facts.1.lines.2']);
    }
  });
});
