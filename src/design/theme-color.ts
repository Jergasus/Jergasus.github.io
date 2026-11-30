/**
 * The page background as plain values, for the one surface CSS cannot reach:
 * the browser's own chrome (Android Chrome's toolbar, Safari's tab bar), which
 * reads <meta name="theme-color"> from the root layouts' `viewport` export.
 * One per colour scheme: themeColor for day, themeColorDark for night. Both
 * must equal the html background in globals.css.
 */
export const themeColor = '#f4efe6';
export const themeColorDark = '#141b2b';
