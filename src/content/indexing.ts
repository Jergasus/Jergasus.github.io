/**
 * Whether search engines are kept out: yes, unless SITE_NOINDEX is exactly "false". The safe side is the default, so a
 * build nobody configured never goes into search by mistake. Going public: SITE_NOINDEX=false where the site is built,
 * and the X-Robots-Tag header taken out of vercel.json, in the same change.
 */
export function isNoindex(value: string | undefined = process.env.SITE_NOINDEX): boolean {
  return value !== 'false';
}

/** The robots metadata for a page: noindex and nofollow, or none at all once the switch is off. */
export function robotsFor(value: string | undefined = process.env.SITE_NOINDEX) {
  return isNoindex(value) ? { index: false, follow: false } : undefined;
}
