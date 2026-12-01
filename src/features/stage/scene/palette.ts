import { Color } from 'three';
import { DRESSINGS, doorColor } from '@/content/dressings';
import { BEATS, type Backdrop, type Dressing } from '@/content/showcase';

/** One dressing's colours as linear three.js colours (DressingSpec, src/content/dressings.ts). */
export interface Palette {
  facade: Color;
  trim: Color;
  door: Color;
  awningA: Color;
  awningB: Color;
  window: Color;
  sign: Color;
  glow: Color;
  /** The pavement slab: the neutral shop's trim; a client's, its beat colour toned by its trim (esc-3, esc-4). */
  plinth: Color;
}

const BACKDROPS: readonly Backdrop[] = ['navy', 'dusk', 'plum', 'terracotta', 'mist', 'cream', 'ember'];
/** Same values as globals.css, for the rare case the custom property cannot be read. */
const FALLBACK: Record<Backdrop, string> = {
  navy: '#0e1a3d',
  dusk: '#15306a',
  plum: '#3a0d2c',
  terracotta: '#e8896a',
  mist: '#d7d6d3',
  cream: '#f1eadb',
  ember: '#16101f',
};

/** The backdrop tokens (`--bd-*`) as the page has them, sRGB hex. */
export function readBackdrops(): Record<Backdrop, string> {
  const style = getComputedStyle(document.documentElement);
  const out = { ...FALLBACK };
  for (const name of BACKDROPS) {
    const value = style.getPropertyValue(`--bd-${name}`).trim();
    if (/^#[0-9a-f]{6}$/i.test(value)) out[name] = value;
  }
  return out;
}

/** The beat a client's dressing belongs to gives the colour of its pavement. */
function backdropOf(dressing: Dressing): Backdrop | null {
  const beat = BEATS.find((b) => b.to.dressing === dressing && dressing !== 'neutral');
  return beat ? beat.backdrop : null;
}

export function palettes(backdrops: Record<Backdrop, string>): Record<Dressing, Palette> {
  const make = (dressing: Dressing): Palette => {
    const spec = DRESSINGS[dressing];
    const bd = backdropOf(dressing);
    return {
      facade: new Color(spec.facade),
      trim: new Color(spec.trim),
      door: new Color(doorColor(spec)),
      awningA: new Color(spec.awning[0]),
      awningB: new Color(spec.awning[1]),
      window: new Color(spec.window),
      sign: new Color(spec.sign.color),
      glow: new Color(spec.sign.glow),
      plinth: bd ? new Color(backdrops[bd]).lerp(new Color(spec.trim), 0.35) : new Color(spec.trim),
    };
  };
  return { neutral: make('neutral'), 'le-tigre-cakes': make('le-tigre-cakes'), 'los-3-toboganes': make('los-3-toboganes') };
}

export const emptyPalette = (): Palette => ({
  facade: new Color(),
  trim: new Color(),
  door: new Color(),
  awningA: new Color(),
  awningB: new Color(),
  window: new Color(),
  sign: new Color(),
  glow: new Color(),
  plinth: new Color(),
});

const KEYS = ['facade', 'trim', 'door', 'awningA', 'awningB', 'window', 'sign', 'glow', 'plinth'] as const;

/** `out` = a → b by t (linear light), in place. */
export function lerpPalette(out: Palette, a: Palette, b: Palette, t: number): Palette {
  for (const key of KEYS) out[key].lerpColors(a[key], b[key], t);
  return out;
}
