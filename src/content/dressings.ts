import type { Locale } from '@/i18n/routing';
import { getProject } from './projects';
import type { Dressing } from './showcase';

/*
 * How the shopfront dresses itself for each client (spec §7, §8.1b). The 3D
 * scene reads these values; nothing here is invented, each comes from the
 * client's own repo (or the approved render for the neutral shop).
 */
export interface DressingSpec {
  facade: string;
  trim: string;
  /** The door leaf; the trim colour when absent (`doorColor`). */
  door?: string;
  awning: [string, string];
  sign: { text: Record<Locale, string>; color: string; glow: string; font: 'display' | 'serif' };
  window: string;
}

/** A client's dressing lives with its project (projects.ts): adding a client is data (spec §8c). */
const clientDressing = (slug: Exclude<Dressing, 'neutral'>): DressingSpec => {
  const dressing = getProject(slug)?.dressing;
  if (!dressing) throw new Error(`${slug} has no dressing`);
  return dressing;
};

export const DRESSINGS: Record<Dressing, DressingSpec> = {
  neutral: {
    // The renders' own clay (art/blender/build_shop.py NEUTRAL): a warm white. The tan the
    // closed shop shows in esc-1 is the cursor light on it, not the clay (the scene adds that light).
    facade: '#e9e5de', // build_shop.py NEUTRAL facade
    trim: '#ddd8cf', // build_shop.py NEUTRAL trim
    awning: ['#f2f0ec', '#e07a55'], // cream and terracotta: build_shop.py beat 5 stripe_a / stripe_b (esc-1, esc-5)
    sign: {
      text: { es: 'TU NEGOCIO', ca: 'EL TEU NEGOCI', en: 'YOUR BUSINESS' },
      color: '#8b5d3b', // matched to esc-1.png (sign lettering)
      glow: '#ffb877', // matched to esc-1.png (warm key light)
      font: 'display',
    },
    window: '#2a2230', // matched to esc-1.png (shuttered window, in shade)
  },
  'le-tigre-cakes': clientDressing('le-tigre-cakes'),
  'los-3-toboganes': clientDressing('los-3-toboganes'),
};

/** The door leaf's colour: its own, or the trim's. */
export const doorColor = (d: DressingSpec): string => d.door ?? d.trim;

/**
 * A project's dressing, or null when it has none yet (a featured case added
 * before its shop data): the film then dresses its shop plainly, unsigned,
 * instead of failing.
 */
export function dressingOf(slug: string): Exclude<Dressing, 'neutral'> | null {
  return slug !== 'neutral' && Object.hasOwn(DRESSINGS, slug) ? (slug as Exclude<Dressing, 'neutral'>) : null;
}
