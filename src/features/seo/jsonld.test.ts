import { describe, expect, it } from 'vitest';
import { contact } from '@/content/contact';
import { SITE_URL } from '@/content/site';
import { creativeWorkJsonLd, jsonLdScript, personJsonLd } from './jsonld';

describe('personJsonLd', () => {
  const person = personJsonLd('Desarrollador web full-stack');

  it('is a schema.org Person with his name, job title and the site url', () => {
    expect(person['@context']).toBe('https://schema.org');
    expect(person['@type']).toBe('Person');
    expect(person.name).toBe('Jesús García');
    expect(person.jobTitle).toBe('Desarrollador web full-stack');
    expect(person.url).toBe(SITE_URL);
  });

  it('sameAs lists GitHub, LinkedIn and Instagram, in that order', () => {
    expect(person.sameAs).toEqual([contact.github, contact.linkedin, contact.instagram]);
  });
});

describe('creativeWorkJsonLd', () => {
  const base = {
    name: 'QuestDay',
    description: 'Daily puzzles inside Discord.',
    pageUrl: `${SITE_URL}/work/questday/`,
    jobTitle: 'Web developer',
  };

  it('is a CreativeWork whose url is the live site when there is one', () => {
    const work = creativeWorkJsonLd({ ...base, liveUrl: 'https://playquestday.com' });
    expect(work['@context']).toBe('https://schema.org');
    expect(work['@type']).toBe('CreativeWork');
    expect(work.name).toBe('QuestDay');
    expect(work.description).toBe('Daily puzzles inside Discord.');
    expect(work.url).toBe('https://playquestday.com');
  });

  it('falls back to the case page url when there is no live site', () => {
    expect(creativeWorkJsonLd({ ...base, liveUrl: null }).url).toBe(base.pageUrl);
  });

  it('names the Person as its author', () => {
    const work = creativeWorkJsonLd({ ...base, liveUrl: null });
    expect(work.author['@type']).toBe('Person');
    expect(work.author.name).toBe('Jesús García');
    expect(work.author.sameAs).toEqual(personJsonLd('x').sameAs);
  });
});

describe('jsonLdScript', () => {
  it('serialises to JSON that cannot close the script tag', () => {
    const out = jsonLdScript({ name: '</script><b>' });
    expect(out).not.toContain('<');
    expect(JSON.parse(out)).toEqual({ name: '</script><b>' });
  });
});
