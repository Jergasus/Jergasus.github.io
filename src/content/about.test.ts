import { describe, expect, it } from 'vitest';
import { routing } from '@/i18n/routing';
import { about, personJsonLd } from './about';

const LABELS = { es: ['Estudios', 'Experiencia', 'Idiomas'], ca: ['Estudis', 'Experiència', 'Idiomes'], en: ['Education', 'Experience', 'Languages'] };
const YEAR = { es: 'Me gradúo en 2027.', ca: 'Em graduo el 2027.', en: 'Graduating in 2027.' };

describe.each(routing.locales)('who he is, %s', (locale) => {
  const { facts } = about[locale], ld = personJsonLd(locale, 'https://example.com');
  const words = facts.map((f) => `${f.title} ${f.lines.join(' ')}`).join(' '), all = JSON.stringify([about[locale], ld]);
  it('tells his studies, his job and his languages, in that order', () => {
    expect(facts.map((f) => f.label)).toEqual(LABELS[locale]);
  });
  it('says the same to people and to search engines', () => {
    expect(words).toContain('Facultat d’Informàtica de Barcelona');
    for (const k of ld.knowsAbout) expect(words).toContain(k);
  });
  it('tells search engines that Jergasus is the same person', () => {
    expect(ld).toMatchObject({ name: 'Jesús García', alternateName: 'Jergasus' });
  });
  it('gives the year he graduates and the technologies a line of their own', () => {
    expect(facts[0].lines).toContain(YEAR[locale]);
    expect(facts[1].lines[1]).toMatch(/^\.NET, React, Angular (y|i|and) Azure\.$/);
  });
  it('has the same lines, and the same figures, as in Spanish', () => {
    const figures = (l: typeof locale) => about[l].facts.map((f) => [f.lines.length, f.lines.join(' ').match(/\d+/g)]);
    expect(figures(locale)).toEqual(figures('es'));
  });
  // until he confirms he has it (owner, 2026-12-29): neither people nor search engines are told he holds the degree
  it('does not say he has the degree yet', () => {
    expect(ld).not.toHaveProperty('hasCredential');
    expect(ld).not.toHaveProperty('alumniOf');
    expect(all).not.toMatch(/graduado|graduat\b|graduated|titulado|titulat\b|alumni|credential/i);
  });
  it('carries no phone and no email', () => {
    expect(all.replace(/linkedin\.com\S+?"/g, '')).not.toMatch(/\w@\S+\.\w|(\d[\s.-]?){9}/);
  });
});
