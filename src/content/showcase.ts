import type { ProjectSlug } from './projects';

/*
 * The page as a story told by one shopfront (spec §8.1). Each section is a
 * beat: the shop moves from `from` (the section's top) to `to` (its bottom)
 * as you scroll through it, and the page behind it changes colour.
 */

export type SectionId = 'hero' | 'opening' | 'le-tigre-cakes' | 'los-3-toboganes' | 'process' | 'products' | 'contact';
export type CaseSlug = 'le-tigre-cakes' | 'los-3-toboganes';
/** How the shop is dressed: its own neutral look, or a client's. */
export type Dressing = 'neutral' | CaseSlug;
/** CSS colour block behind the section, in order: night, dusk, Le Tigre, Toboganes, process, products, contact. */
export type Backdrop = 'navy' | 'dusk' | 'plum' | 'terracotta' | 'mist' | 'cream' | 'ember';

export interface ShopState {
  /** 0 down, 1 up. */
  shutter: number;
  /** 0 shut, 1 open. */
  door: number;
  /** 0 whole, 1 exploded into layers. */
  explode: number;
  /** 0 dark, 1 lit. */
  lights: number;
  dressing: Dressing;
  /** The clip that plays in the window, if any. */
  screen: CaseSlug | null;
  visible: boolean;
}

export interface Beat {
  id: SectionId;
  backdrop: Backdrop;
  from: ShopState;
  to: ShopState;
}

const REST: ShopState = { shutter: 0, door: 0, explode: 0, lights: 0, dressing: 'neutral', screen: null, visible: true };

/** An open, lit shop dressed as a client, its site playing in the window. */
const dressed = (slug: CaseSlug): ShopState => ({ ...REST, shutter: 1, lights: 1, dressing: slug, screen: slug });

const OPEN_NEUTRAL: ShopState = { ...REST, shutter: 1, lights: 1 };

export const BEATS: readonly Beat[] = [
  { id: 'hero', backdrop: 'navy', from: REST, to: REST },
  { id: 'opening', backdrop: 'dusk', from: REST, to: OPEN_NEUTRAL },
  { id: 'le-tigre-cakes', backdrop: 'plum', from: dressed('le-tigre-cakes'), to: dressed('le-tigre-cakes') },
  { id: 'los-3-toboganes', backdrop: 'terracotta', from: dressed('los-3-toboganes'), to: dressed('los-3-toboganes') },
  { id: 'process', backdrop: 'mist', from: OPEN_NEUTRAL, to: { ...OPEN_NEUTRAL, explode: 1 } },
  { id: 'products', backdrop: 'cream', from: { ...OPEN_NEUTRAL, visible: false }, to: { ...OPEN_NEUTRAL, visible: false } },
  { id: 'contact', backdrop: 'ember', from: OPEN_NEUTRAL, to: { ...OPEN_NEUTRAL, door: 1 } },
];

export const SECTION_ORDER: readonly SectionId[] = BEATS.map((b) => b.id);

/** The client sites the shop dresses as. */
export const CASES: readonly CaseSlug[] = ['le-tigre-cakes', 'los-3-toboganes'];

/** The products shown as compact cards: HTML only, the shop is hidden. */
export const PRODUCTS: readonly ProjectSlug[] = ['questday', 'sakurai', 'rally-voley'];

/**
 * The colour block a case page sits on: the same one its client's section has
 * on the home (plum for Le Tigre, terracotta for Los Tres Toboganes), and
 * cream or mist for the products, as in the strip they live in.
 */
const CASE_BACKDROP: Partial<Record<ProjectSlug, Backdrop>> = {
  'le-tigre-cakes': 'plum',
  'los-3-toboganes': 'terracotta',
  questday: 'cream',
  sakurai: 'mist',
  'rally-voley': 'cream',
};

export function caseBackdrop(slug: ProjectSlug): Backdrop {
  return CASE_BACKDROP[slug] ?? 'cream';
}
