/**
 * The page background as plain values, for the one surface CSS cannot reach:
 * the browser's own chrome (Android Chrome's toolbar, Safari's tab bar), which
 * reads <meta name="theme-color"> from the root layouts' `viewport` export.
 * One per colour scheme: themeColor for light, themeColorDark for dark. The
 * page opens on the hero's navy block in both, so both are --bd-navy, and
 * both must equal the html background in globals.css.
 */
export const themeColor = '#0e1a3d';
export const themeColorDark = '#0e1a3d';
