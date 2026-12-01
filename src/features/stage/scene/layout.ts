import { DESKTOP_QUERY, LANDSCAPE_QUERY, pickLayout, type Layout } from '../director';

let queries: { desktop: MediaQueryList; landscape: MediaQueryList } | null = null;

/** The layout the viewport is in right now (director.ts `pickLayout`); the media queries are made once. */
export function currentLayout(): Layout {
  queries ??= { desktop: window.matchMedia(DESKTOP_QUERY), landscape: window.matchMedia(LANDSCAPE_QUERY) };
  return pickLayout({ desktop: queries.desktop.matches, landscape: queries.landscape.matches });
}
