/**
 * The page background as plain values, for the one surface CSS cannot reach:
 * the browser's own chrome (Android Chrome's toolbar, Safari's tab bar), which
 * reads <meta name="theme-color"> from the root layouts' `viewport` export.
 * One per colour scheme: themeColor for day, themeColorDark for night. The
 * matsuri street is always night, so both are --night, and both must equal
 * the html background in globals.css.
 */
export const themeColor = '#0f1330';
export const themeColorDark = '#0f1330';
