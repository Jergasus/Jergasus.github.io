import type { Format } from './sequence';

/*
 * The torii loader's drawing (spec §8h): the first torii of the poster frame
 * (the journey's frame 0, the foot of the path), as the lines a hand would
 * draw, in the frame's own pixels at its design size (the frames are this
 * size × their DPR, same aspect). The SVG covers the view as the poster does
 * (viewBox = the design size, `xMidYMid slice` = object-fit: cover), so each
 * line lands on its part of the torii. Measured from the look-dev still of
 * the foot (the poster's camera); journey.spec.ts checks the registration on
 * the poster itself: the pillars, the nuki and the strut lie on its vermilion.
 *
 * Drawn in order: the pillars bottom up, the nuki, the kasagi, the strut.
 */

export interface ToriiStroke {
  d: string;
  /** The stroke lies on vermilion in the poster (the kasagi's top is black lacquer). */
  red: boolean;
}

export interface ToriiDrawing {
  size: [number, number];
  strokes: ToriiStroke[];
}

export const TORII: Record<Format, ToriiDrawing> = {
  phone: {
    size: [390, 844],
    strokes: [
      { d: 'M19 630 L19 252', red: true },
      { d: 'M358 630 L356 252', red: true },
      { d: 'M0 344 L378 342', red: true },
      { d: 'M-6 216 Q195 232 396 216', red: false },
      { d: 'M186 252 L186 334', red: true },
    ],
  },
  desktop: {
    size: [1440, 900],
    strokes: [
      { d: 'M534 666 L537 270', red: true },
      { d: 'M889 664 L887 270', red: true },
      { d: 'M512 366 L912 366', red: true },
      { d: 'M448 226 Q712 250 976 226', red: false },
      { d: 'M711 264 L711 340', red: true },
    ],
  },
};
