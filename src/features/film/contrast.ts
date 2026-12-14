/*
 * WCAG contrast helpers, used by the tests that check text over the film (the pond panel over the live
 * underwater scene).
 */

export type Rgb = readonly number[];

/** A computed colour ('rgb(r, g, b)', 'rgba(r, g, b, a)' or a color-mix's 'color(srgb r g b / a)') as [r, g, b, a]. Pure. */
export function parseRgb(css: string): [number, number, number, number] {
  const srgb = css.match(/color\(srgb\s+([^)]+)\)/);
  if (srgb) {
    const [r, g, b, a = 1] = srgb[1].split(/[\s/]+/).filter(Boolean).map(Number);
    return [r * 255, g * 255, b * 255, a];
  }
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (!m) return [0, 0, 0, 0];
  const [r, g, b, a = 1] = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
  return [r, g, b, a];
}

/** WCAG relative luminance of an sRGB colour (0..255 channels). Pure. */
export function luminance([r, g, b]: Rgb): number {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

/** WCAG contrast ratio between two colours. Pure. */
export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
