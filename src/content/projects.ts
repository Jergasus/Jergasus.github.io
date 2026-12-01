export type ProjectSlug = 'le-tigre-cakes' | 'los-3-toboganes' | 'questday' | 'sakurai' | 'rally-voley' | 'yokaido';
export type ProjectStatus = 'live' | 'building' | 'wip';

/** A `business` is a site built for a real local business; a `product` is one of his own. */
export type ProjectKind = 'business' | 'product';

export interface Project {
  slug: ProjectSlug;
  name: string;
  status: ProjectStatus;
  kind: ProjectKind;
  liveUrl: string | null;
  stack: string[];
  hasCaseStudy: boolean;
  preview: { avif: string; webp: string } | null;
}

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
  },
  {
    slug: 'yokaido',
    name: 'Yokaido',
    status: 'wip',
    kind: 'product',
    liveUrl: null,
    stack: ['Godot 4'],
    hasCaseStudy: false,
    preview: null,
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
