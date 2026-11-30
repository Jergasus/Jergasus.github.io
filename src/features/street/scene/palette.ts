import type { StallTheme } from '@/content/stalls';

/**
 * The street's colours. The first block repeats the CSS tokens in
 * src/app/globals.css (palette.test.ts keeps them equal), so the HTML and the
 * 3D read as one night. The rest are 3D-only tones derived from them.
 */
export const PALETTE = {
  night: '#0f1330',
  night2: '#1c2558',
  lantern: '#ffb54a',
  paper: '#f4ead3',
  wood: '#9a6440',
  ink: '#1a1520',
  torii: '#ea4c30',

  /** Sky at the horizon and the fog: indigo warmed by the lantern haze. */
  horizon: '#3a3466',
  /** Moonlight, cool against the lanterns. */
  moon: '#9fb0ff',
  /** Hemisphere fill: the sky side and the warm ground bounce. */
  skyFill: '#3b4a8f',
  groundFill: '#6a3a22',
  /** Lantern light on stalls and faces. */
  lanternLight: '#ffa65a',
  /** A red lantern's glow. */
  redGlow: '#ff5a36',
} as const;

/** One noren colour per stall theme (white panels tinted in code). */
export const NOREN_TINT: Record<StallTheme, string> = {
  sweets: '#d65468',
  games: '#3c4b93',
  omikuji: '#e48da0',
  ball: '#d39a36',
  masks: '#3b3541',
  closed: '#8b8892',
};

/** Linear fog in metres: the street fades into the horizon colour by `far`. */
export const FOG = { near: 9, far: 44 } as const;
