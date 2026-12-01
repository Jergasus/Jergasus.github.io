import type { Locale } from '@/i18n/routing';
import type { Dressing } from './showcase';

/*
 * How the shopfront dresses itself for each client (spec §7, §8.1b). The 3D
 * scene reads these values; nothing here is invented, each comes from the
 * client's own repo (or the approved render for the neutral shop).
 */
export interface DressingSpec {
  facade: string;
  trim: string;
  awning: [string, string];
  sign: { text: Record<Locale, string>; color: string; glow: string; font: 'display' | 'serif' };
  window: string;
}

const same = (name: string): Record<Locale, string> => ({ es: name, ca: name, en: name });

export const DRESSINGS: Record<Dressing, DressingSpec> = {
  neutral: {
    // All neutral values: matched to esc-1.png (lit facade, awning and sign sampled).
    facade: '#cd9e73', // matched to esc-1.png (lit facade)
    trim: '#e6c4aa', // matched to esc-1.png (cornice / awning cream)
    awning: ['#e6c4aa', '#b9763f'], // matched to esc-1.png (warm cream and terracotta stripes)
    sign: {
      text: { es: 'TU NEGOCIO', ca: 'EL TEU NEGOCI', en: 'YOUR BUSINESS' },
      color: '#8b5d3b', // matched to esc-1.png (sign lettering)
      glow: '#ffb877', // matched to esc-1.png (warm key light)
      font: 'display',
    },
    window: '#2a2230', // matched to esc-1.png (shuttered window, in shade)
  },
  'le-tigre-cakes': {
    // Source: /Users/jergasus/Instagram Websites/Le Tigre Cakes/src/app/globals.css @theme
    facade: '#17101c', // --color-dough (raised surface on the night wall)
    trim: '#21172a', // --color-dough-deep
    awning: ['#ff2ec4', '#0e0a12'], // --color-neon, --color-cream (the night base)
    sign: {
      text: same('LE TIGRE'),
      color: '#ffe3f7', // --color-neon-core
      glow: '#ff2ec4', // --color-neon
      font: 'display', // --font-neon (Righteous), the sign face
    },
    window: '#08050b', // --color-espresso (deepest night)
  },
  'los-3-toboganes': {
    // Source: /Users/jergasus/WEB/los-3-toboganes/src/app/globals.css @theme
    facade: '#f6f0e6', // --color-paper (the cream background)
    trim: '#d9cbb5', // --color-stone
    awning: ['#8c2a2a', '#f6f0e6'], // --color-burgundy, --color-paper
    sign: {
      text: same('LOS TRES TOBOGANES'),
      color: '#8c2a2a', // --color-burgundy
      glow: '#5e1b1d', // --color-burgundy-deep
      font: 'serif', // --font-display (Zilla Slab)
    },
    window: '#1c1a17', // --color-ink
  },
};
