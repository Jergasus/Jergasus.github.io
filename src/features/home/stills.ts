import type { BeatId } from '@/content/story';

/*
 * The calm page's stills (spec §2, §8i): one per beat of the journey, rendered by the film itself
 * (scripts/capture-stills.ts) at a fixed progress, into public/film/stills/. They carry no localised text
 * (the noren names and the scroll's signature read the same in es, ca and en), so one set serves every locale.
 */

/** A crop: the viewport the film is rendered at (CSS px, at a pixel ratio of 1.5) and the widths encoded. */
export type StillCrop = 'wide' | 'tall' | 'screen';

export const STILL_CROPS: Record<StillCrop, { viewport: { width: number; height: number }; widths: readonly number[] }> = {
  /** Desktop and landscape: the film's desktop framing (16:10). */
  wide: { viewport: { width: 1440, height: 900 }, widths: [800, 1600, 2160] },
  /** A phone's beat: the film's phone framing, 3:5. */
  tall: { viewport: { width: 600, height: 1000 }, widths: [600, 900] },
  /** A phone's whole screen (the opening): the film's first frame on a phone, 6:13. */
  screen: { viewport: { width: 600, height: 1300 }, widths: [600, 900] },
};

export interface Still {
  /** The file's name, and the beat it stands for. */
  id: BeatId;
  /** The film's progress it is rendered at (the plaza, at rest, on its arrival view). */
  p: number;
  /** The crop for desktop and the crop for a phone. */
  wide: 'wide';
  phone: 'tall' | 'screen';
}

/**
 * The five stills: the open hanging scroll on its wall; the first torii at the foot of the climb; inside the
 * torii tunnel; the clouds parting over the plaza; the plaza at rest with its stalls and the pond. Their progress
 * values were picked from a sweep of the journey (content/story.ts BEATS: the foot ends at 0.221, the climb at
 * 0.636, the clouds at 0.750, the descent at 0.824).
 */
export const STILLS: readonly Still[] = [
  { id: 'foot', p: 0, wide: 'wide', phone: 'screen' },
  { id: 'climb', p: 0.2708, wide: 'wide', phone: 'tall' },
  { id: 'clouds', p: 0.6997, wide: 'wide', phone: 'tall' },
  { id: 'descent', p: 0.785, wide: 'wide', phone: 'tall' },
  { id: 'hub', p: 1, wide: 'wide', phone: 'tall' },
];

export const STILLS_BASE = '/film/stills';

/** A still's budget per file, by its width (AVIF and WebP alike). */
export const stillBudget = (width: number): number => (width <= 640 ? 60_000 : width <= 1000 ? 110_000 : width <= 1700 ? 200_000 : 300_000);

export function stillFile(id: string, crop: StillCrop, width: number, ext: 'avif' | 'webp'): string {
  return `${id}.${crop}-${width}.${ext}`;
}

export function stillOf(id: BeatId): Still | undefined {
  return STILLS.find((s) => s.id === id);
}

/** A `srcset` for one crop and format: every encoded width. */
export function stillSrcSet(id: string, crop: StillCrop, ext: 'avif' | 'webp'): string {
  return STILL_CROPS[crop].widths.map((w) => `${STILLS_BASE}/${stillFile(id, crop, w, ext)} ${w}w`).join(', ');
}
