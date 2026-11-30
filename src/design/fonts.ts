import localFont from 'next/font/local';

/*
 * Typefaces, self-hosted (SIL OFL 1.1, licences in ./fonts), Latin subset:
 * covers Spanish and Catalan (à è é í ï ò ó ú ü ç ñ, l·l). Each `.variable`
 * class declares one font variable; globals.css reads them as --font-sans and
 * --font-mono. Every root document puts both on <html> (fontVariables).
 */

/** IBM Plex Sans (wght 400–600): long-form text (case studies, bio). */
export const sansFont = localFont({
  src: './fonts/ibm-plex-sans-wght-latin.woff2',
  weight: '400 600',
  variable: '--font-sans',
  fallback: ['sans-serif'],
});

/** IBM Plex Mono (400 and 500): data, labels and code. */
export const monoFont = localFont({
  src: [
    { path: './fonts/ibm-plex-mono-400-latin.woff2', weight: '400', style: 'normal' },
    { path: './fonts/ibm-plex-mono-500-latin.woff2', weight: '500', style: 'normal' },
  ],
  variable: '--font-mono',
  fallback: ['ui-monospace', 'monospace'],
  adjustFontFallback: false,
});

/** The variable classes, for the className of every root <html>. */
export const fontVariables = [sansFont.variable, monoFont.variable].join(' ');
