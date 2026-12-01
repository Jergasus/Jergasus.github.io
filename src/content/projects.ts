import type { DressingSpec } from './dressings';

export type ProjectSlug = 'le-tigre-cakes' | 'los-3-toboganes' | 'questday' | 'sakurai' | 'rally-voley';
export type ProjectStatus = 'live' | 'building' | 'wip';

/** A `business` is a site built for a real local business; a `product` is one of his own. */
export type ProjectKind = 'business' | 'product';

/** One layout's film media (scripts/capture-shots.ts): the first-screen shot the build slices. */
export interface FilmMedia {
  shot: string;
}

/**
 * How a case's site builds itself in its story (spec §8f/§8g): `fly`, its pieces fly in over a
 * blueprint and click into place (Le Tigre's); `paper`, it arrives as a folded sheet and unfolds.
 */
export type BuildStyle = 'fly' | 'paper';

export interface Project {
  slug: ProjectSlug;
  name: string;
  status: ProjectStatus;
  kind: ProjectKind;
  liveUrl: string | null;
  stack: string[];
  hasCaseStudy: boolean;
  preview: { avif: string; webp: string } | null;
  /**
   * A featured case gets the film's full dive and build (spec §8c, 2-3 of them):
   * swapping in a better case is this flag plus its film media.
   */
  featured: boolean;
  /** The phone (390 px) and desktop (1440 px) film media and its build style; null when not featured (no story). */
  film: { mobile: FilmMedia; desktop: FilmMedia; build: BuildStyle } | null;
  /** How its shop dresses in the street (business clients); null for products. */
  dressing: DressingSpec | null;
}

/** The film media a featured case's capture writes (scripts/capture-shots.ts). */
const filmMedia = (slug: ProjectSlug, build: BuildStyle): Project['film'] => ({
  mobile: { shot: `/film/shots/${slug}.390.webp` },
  desktop: { shot: `/film/shots/${slug}.1440.webp` },
  build,
});

const same = (name: string) => ({ es: name, ca: name, en: name });

export const projects: readonly Project[] = [
  {
    slug: 'le-tigre-cakes',
    name: 'Le Tigre Cakes',
    status: 'live',
    kind: 'business',
    liveUrl: 'https://le-tigre-cakes.vercel.app',
    stack: ['Next.js 16', 'React 19', 'Tailwind 4', 'GSAP', 'three.js', 'React Three Fiber'],
    hasCaseStudy: true,
    preview: { avif: '/previews/le-tigre-cakes.avif', webp: '/previews/le-tigre-cakes.webp' },
    featured: true,
    film: filmMedia('le-tigre-cakes', 'fly'),
    dressing: {
      // Sources: /Users/jergasus/Instagram Websites/Le Tigre Cakes/src/app/globals.css @theme for the
      // brand colours; the clay itself is the approved render's near-black charcoal (esc-3), whose
      // values are art/blender/build_shop.py beat 3 (the site's --color-dough #17101c read as purple).
      facade: '#26222b', // build_shop.py beat 3 facade (charcoal)
      trim: '#312c37', // build_shop.py beat 3 trim
      awning: ['#ff2ec4', '#0e0a12'], // --color-neon, --color-cream (the night base)
      sign: {
        text: same('LE TIGRE'),
        color: '#ffe3f7', // --color-neon-core
        glow: '#ff2ec4', // --color-neon
        font: 'display', // --font-neon (Righteous), the sign face
      },
      window: '#08050b', // --color-espresso (deepest night)
    },
  },
  {
    slug: 'los-3-toboganes',
    name: 'Los Tres Toboganes',
    status: 'live',
    kind: 'business',
    liveUrl: 'https://los-3-toboganes.vercel.app',
    // Read from its package.json: what the case page lists must match the repo.
    stack: ['Next.js 16', 'React 19', 'Tailwind 4', 'shadcn/ui', 'GSAP', 'next-intl', 'Vitest', 'Playwright'],
    hasCaseStudy: true,
    preview: { avif: '/previews/los-3-toboganes.avif', webp: '/previews/los-3-toboganes.webp' },
    featured: true,
    film: filmMedia('los-3-toboganes', 'paper'),
    dressing: {
      // Source: /Users/jergasus/WEB/los-3-toboganes/src/app/globals.css @theme
      facade: '#f6f0e6', // --color-paper (the cream background)
      trim: '#d9cbb5', // --color-stone
      door: '#5e1b1d', // --color-burgundy-deep (the burgundy door of esc-4)
      awning: ['#8c2a2a', '#f6f0e6'], // --color-burgundy, --color-paper
      sign: {
        text: same('LOS TRES TOBOGANES'),
        color: '#8c2a2a', // --color-burgundy
        glow: '#5e1b1d', // --color-burgundy-deep
        font: 'serif', // --font-display (Zilla Slab)
      },
      window: '#1c1a17', // --color-ink
    },
  },
  {
    slug: 'questday',
    name: 'QuestDay',
    status: 'live',
    kind: 'product',
    liveUrl: 'https://playquestday.com',
    stack: [
      'Next.js 16',
      'React 19',
      'Cloudflare Workers',
      'D1',
      'Hono',
      'GSAP',
      'next-intl',
      'Discord Embedded App SDK',
      'Vitest',
      'Playwright',
    ],
    hasCaseStudy: true,
    preview: { avif: '/previews/questday.avif', webp: '/previews/questday.webp' },
    featured: false,
    film: null,
    dressing: null,
  },
  {
    slug: 'sakurai',
    name: 'SakurAI',
    status: 'live',
    kind: 'product',
    liveUrl: 'https://www.getsakurai.com',
    stack: ['NestJS', 'MongoDB', 'Google Gemini', 'Angular'],
    hasCaseStudy: true,
    preview: { avif: '/previews/sakurai.avif', webp: '/previews/sakurai.webp' },
    featured: false,
    film: null,
    dressing: null,
  },
  {
    slug: 'rally-voley',
    name: 'Rally Voley',
    status: 'building',
    kind: 'product',
    liveUrl: null,
    // Spanish-only by design, so no next-intl (rally-voley spec §3).
    stack: ['Next.js 16', 'GSAP', 'Dexie', 'Cloudflare Workers', 'D1', 'Vitest', 'Playwright'],
    hasCaseStudy: true,
    preview: { avif: '/previews/rally-voley.avif', webp: '/previews/rally-voley.webp' },
    featured: false,
    film: null,
    dressing: null,
  },
];

export function getProject(slug: string): Project | undefined {
  return projects.find((p) => p.slug === slug);
}

export const caseStudySlugs: ProjectSlug[] = projects
  .filter((p) => p.hasCaseStudy)
  .map((p) => p.slug);

/** True for the slugs that have a case page (route params arrive as plain strings). */
export function isCaseStudySlug(slug: string): slug is ProjectSlug {
  return (caseStudySlugs as string[]).includes(slug);
}
