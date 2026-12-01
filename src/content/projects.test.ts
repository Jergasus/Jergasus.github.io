import { describe, expect, it } from 'vitest';
import { caseStudySlugs, getProject, isCaseStudySlug, projects } from './projects';

describe('projects', () => {
  it('order is le-tigre-cakes, los-3-toboganes, questday, sakurai, rally-voley, yokaido', () => {
    expect(projects.map((p) => p.slug)).toEqual([
      'le-tigre-cakes',
      'los-3-toboganes',
      'questday',
      'sakurai',
      'rally-voley',
      'yokaido',
    ]);
  });

  it('le-tigre-cakes is live with a case study', () => {
    const tigre = projects.find((p) => p.slug === 'le-tigre-cakes');
    expect(tigre?.liveUrl).toBe('https://le-tigre-cakes.vercel.app');
    expect(tigre?.status).toBe('live');
    expect(tigre?.hasCaseStudy).toBe(true);
  });

  it('los-3-toboganes is a live business with a case study and a preview', () => {
    const toboganes = projects.find((p) => p.slug === 'los-3-toboganes');
    expect(toboganes?.liveUrl).toBe('https://los-3-toboganes.vercel.app');
    expect(toboganes?.status).toBe('live');
    expect(toboganes?.kind).toBe('business');
    expect(toboganes?.hasCaseStudy).toBe(true);
    expect(toboganes?.preview).toEqual({
      avif: '/previews/los-3-toboganes.avif',
      webp: '/previews/los-3-toboganes.webp',
    });
    expect(toboganes?.stack.length).toBeGreaterThan(0);
  });

  it('every project has a kind: the two client sites are businesses, the rest products', () => {
    const kinds = Object.fromEntries(projects.map((p) => [p.slug, p.kind]));
    expect(kinds).toEqual({
      'le-tigre-cakes': 'business',
      'los-3-toboganes': 'business',
      questday: 'product',
      sakurai: 'product',
      'rally-voley': 'product',
      yokaido: 'product',
    });
  });

  it('yokaido has hasCaseStudy false, liveUrl null, status wip', () => {
    const yokaido = projects.find((p) => p.slug === 'yokaido');
    expect(yokaido?.hasCaseStudy).toBe(false);
    expect(yokaido?.liveUrl).toBeNull();
    expect(yokaido?.status).toBe('wip');
  });

  it('rally-voley has liveUrl null', () => {
    const rally = projects.find((p) => p.slug === 'rally-voley');
    expect(rally?.liveUrl).toBeNull();
  });

  // The case page lists the whole stack, so it must match the repo. Rally
  // Voley is Spanish-only by design ("No next-intl: one language", its
  // docs/superpowers/specs/2026-11-15-rally-voley-design.md §3).
  it('rally-voley stack has no next-intl', () => {
    const rally = projects.find((p) => p.slug === 'rally-voley');
    expect(rally?.stack).not.toContain('next-intl');
  });

  it('caseStudySlugs lists the five case studies', () => {
    expect(caseStudySlugs).toEqual(['le-tigre-cakes', 'los-3-toboganes', 'questday', 'sakurai', 'rally-voley']);
  });

  it('getProject returns the matching project', () => {
    expect(getProject('questday')?.name).toBe('QuestDay');
  });

  it('isCaseStudySlug accepts only the five case studies', () => {
    expect(caseStudySlugs.every(isCaseStudySlug)).toBe(true);
    expect(isCaseStudySlug('yokaido')).toBe(false);
    expect(isCaseStudySlug('unknown')).toBe(false);
  });

  it('getProject returns undefined for unknown slug', () => {
    expect(getProject('unknown')).toBeUndefined();
  });
});
