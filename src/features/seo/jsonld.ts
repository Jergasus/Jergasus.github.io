import { contact } from '@/content/contact';
import { SITE_NAME, SITE_URL } from '@/content/site';

/** Structured data for search engines (schema.org), as plain objects. */

export interface PersonJsonLd {
  '@context'?: 'https://schema.org';
  '@type': 'Person';
  name: string;
  jobTitle: string;
  url: string;
  sameAs: string[];
}

export interface CreativeWorkJsonLd {
  '@context': 'https://schema.org';
  '@type': 'CreativeWork';
  name: string;
  description: string;
  url: string;
  author: PersonJsonLd;
}

const person = (jobTitle: string): PersonJsonLd => ({
  '@type': 'Person',
  name: SITE_NAME,
  jobTitle,
  url: SITE_URL,
  sameAs: [contact.github, contact.linkedin, contact.instagram],
});

/** Jesús himself, for the home pages. */
export function personJsonLd(jobTitle: string): PersonJsonLd & { '@context': 'https://schema.org' } {
  return { '@context': 'https://schema.org', ...person(jobTitle) };
}

/** A case page: the project, pointing at its live site when it has one, else at the case page. */
export function creativeWorkJsonLd(input: {
  name: string;
  description: string;
  pageUrl: string;
  liveUrl: string | null;
  jobTitle: string;
}): CreativeWorkJsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'CreativeWork',
    name: input.name,
    description: input.description,
    url: input.liveUrl ?? input.pageUrl,
    // The author sits inside the work, so it needs no context of its own.
    author: person(input.jobTitle),
  };
}

/** JSON for a `<script type="application/ld+json">`; `<` is escaped so no value can close the tag. */
export function jsonLdScript(data: object): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
