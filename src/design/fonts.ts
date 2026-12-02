import localFont from 'next/font/local';

/*
 * Typefaces, self-hosted (SIL OFL 1.1, licences in ./fonts). The woff2 files
 * are built by scripts/subset-fonts.mjs: a Latin subset that covers Spanish
 * and Catalan (à è é í ï ò ó ú ü ç ñ, l·l). Each `.variable` class declares
 * one font variable; globals.css reads them (--ff-display, --ff-text,
 * --ff-mono). Every root document puts all three on <html> (fontVariables).
 */

/** Schibsted Grotesk ExtraBold (800): the statement headlines, names and headings. */
export const displayFont = localFont({
  src: './fonts/schibsted-grotesk-800-latin.woff2',
  weight: '800',
  variable: '--ff-display',
  fallback: ['Helvetica Neue', 'Arial', 'sans-serif'],
  // Not preloaded: the home's first screen has no headline (only the mono name over the canvas), and the swap
  // from the metric-matched fallback keeps every other page's first paint (review 4d, Lighthouse LCP).
  preload: false,
});

/** Atkinson Hyperlegible Next (wght 400–700): everything people read. */
export const textFont = localFont({
  src: './fonts/atkinson-hyperlegible-next-latin.woff2',
  weight: '400 700',
  variable: '--ff-text',
  fallback: ['system-ui', 'sans-serif'],
  preload: false,
});

/** Geist Mono Medium (500): the small kickers and the process numerals; the home's first screen (its name). Preloaded. */
export const monoFont = localFont({
  src: './fonts/geist-mono-500-latin.woff2',
  weight: '500',
  variable: '--ff-mono',
  fallback: ['ui-monospace', 'Menlo', 'monospace'],
});

/** The variable classes, for the className of every root <html>. */
export const fontVariables = [displayFont.variable, textFont.variable, monoFont.variable].join(' ');
