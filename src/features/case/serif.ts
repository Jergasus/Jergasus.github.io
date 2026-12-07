import localFont from 'next/font/local';

/**
 * Cormorant Garamond SemiBold (600), the display face of SakurAI's own landing (getsakurai.com): its case page's
 * name and headings only. One weight, Latin subset (scripts/subset-fonts.mjs), ~36 KB. Not preloaded: the browser
 * fetches it only on a page that sets type in it (the SakurAI case page), and Georgia stands in until it arrives.
 */
export const serifFont = localFont({
  src: '../../design/fonts/cormorant-garamond-600-latin.woff2',
  weight: '600',
  variable: '--ff-serif',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
  preload: false,
});
