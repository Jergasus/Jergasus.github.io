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
  /** The door leaf; the trim colour when absent (`doorColor`). */
  door?: string;
  awning: [string, string];
  sign: { text: Record<Locale, string>; color: string; glow: string; font: 'display' | 'serif' };
  window: string;
}

const same = (name: string): Record<Locale, string> => ({ es: name, ca: name, en: name });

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
  'le-tigre-cakes': {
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
  'los-3-toboganes': {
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
};

/** The door leaf's colour: its own, or the trim's. */
export const doorColor = (d: DressingSpec): string => d.door ?? d.trim;
