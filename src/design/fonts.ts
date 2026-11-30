import localFont from 'next/font/local';

/*
 * Typefaces, self-hosted (SIL OFL 1.1, licences in ./fonts). The woff2 files
 * are built by scripts/subset-fonts.mjs: a Latin subset that covers Spanish
 * and Catalan (à è é í ï ò ó ú ü ç ñ, l·l), plus a kanji subset with only the
 * stall numerals and 祭. Each `.variable` class declares one font variable;
 * globals.css reads them (--ff-display, --ff-text, --ff-kanji). Every root document puts all three on <html>
 * (fontVariables).
 */

/** Bricolage Grotesque (wght 500–800, wdth 90, opsz 96): names and headings. */
export const displayFont = localFont({
  src: './fonts/bricolage-grotesque-latin.woff2',
  weight: '500 800',
  variable: '--ff-display',
  fallback: ['system-ui', 'sans-serif'],
});

/** Atkinson Hyperlegible Next (wght 400–700): everything people read. */
export const textFont = localFont({
  src: './fonts/atkinson-hyperlegible-next-latin.woff2',
  weight: '400 700',
  variable: '--ff-text',
  fallback: ['system-ui', 'sans-serif'],
});

/** Shippori Mincho B1 ExtraBold, 一二三四五祭 only: the stall numerals. */
export const kanjiFont = localFont({
  src: './fonts/shippori-mincho-b1-800-kanji.woff2',
  weight: '800',
  variable: '--ff-kanji',
  fallback: ['serif'],
  adjustFontFallback: false,
});

/** The variable classes, for the className of every root <html>. */
export const fontVariables = [displayFont.variable, textFont.variable, kanjiFont.variable].join(' ');
