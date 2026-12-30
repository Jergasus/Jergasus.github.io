import type { Locale } from '@/i18n/routing';
import { contact } from './contact';

/**
 * Who he is, in one place and in the three languages: the only file to edit when a date or a line changes. The page and
 * what search engines read both come from here.
 */
export interface Fact { label: string; title: string; /** Each one, a line of its own. */ lines: readonly string[] }
export interface About {
  /** One sentence: what search engines and the shared link say. */
  description: string;
  facts: readonly [studies: Fact, job: Fact, languages: Fact];
}

const FACULTY = 'Facultat d’Informàtica de Barcelona, UPC.';
export const about: Record<Locale, About> = {
  es: {
    description: 'Webs a medida para negocios y desarrollo de software full-stack.',
    facts: [
      { label: 'Estudios', title: 'Ingeniería Informática', lines: [FACULTY, 'Me gradúo en 2027.'] },
      { label: 'Experiencia', title: 'Zurich Insurance', lines: ['Software Engineer Intern, de junio de 2025 a enero de 2027.', '.NET, React, Angular y Azure.', 'Sprints con Scrum, arquitectura e IA.'] },
      { label: 'Idiomas', title: 'Castellano, catalán e inglés', lines: ['Inglés con First Certificate. Alemán, A1.'] },
    ],
  },
  ca: {
    description: 'Webs a mida per a negocis i desenvolupament de programari full-stack.',
    facts: [
      { label: 'Estudis', title: 'Enginyeria Informàtica', lines: [FACULTY, 'Em graduo el 2027.'] },
      { label: 'Experiència', title: 'Zurich Insurance', lines: ['Software Engineer Intern, de juny de 2025 a gener de 2027.', '.NET, React, Angular i Azure.', 'Esprints amb Scrum, arquitectura i IA.'] },
      { label: 'Idiomes', title: 'Català, castellà i anglès', lines: ['Anglès amb First Certificate. Alemany, A1.'] },
    ],
  },
  en: {
    description: 'Custom websites for businesses and full-stack software development.',
    facts: [
      { label: 'Education', title: 'Computer Engineering', lines: [FACULTY, 'Graduating in 2027.'] },
      { label: 'Experience', title: 'Zurich Insurance', lines: ['Software Engineer Intern, June 2025 to January 2027.', '.NET, React, Angular and Azure.', 'Scrum sprints, architecture and AI.'] },
      { label: 'Languages', title: 'Spanish, Catalan and English', lines: ['English: First Certificate. German: A1.'] },
    ],
  },
};

/** For search engines: the same facts, and no phone nor email. The degree (alumniOf, hasCredential) waits until he has it. */
export const personJsonLd = (locale: Locale, url: string) => ({
  '@context': 'https://schema.org',
  '@type': 'Person',
  name: 'Jesús García',
  alternateName: 'Jergasus',
  url,
  sameAs: [contact.linkedin, contact.github, contact.instagram],
  description: about[locale].description,
  knowsLanguage: ['es', 'ca', 'en', 'de'],
  knowsAbout: ['.NET', 'React', 'Angular', 'Azure', 'Scrum'],
});
