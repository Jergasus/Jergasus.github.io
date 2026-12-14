/*
 * Opening and closing the real site (owner, 2026-12-01, after Igloo's
 * click-to-explore): the film zooms toward the tap point, then blurs out, and
 * the site's panel arrives out of that blur, growing from the tap point,
 * sharp at the end. Closing is the
 * reverse, shorter. Only transform, filter and opacity move (compositor
 * friendly), and the blur lasts only the end of the zoom. No three.js here.
 */

/** The open (ms): the film's zoom runs the whole way; the site comes in out of its blur, over its last 60%. */
export const OPEN = { total: 640, siteDelay: 260, site: 380 } as const;
/** The close (ms): the site leaves fast (ease-out: it answers at once) while the film un-blurs and zooms back. */
export const CLOSE = { total: 450, site: 200 } as const;

/**
 * The zoom's curve (Task 6c, motion audit 4): it answers the tap at once and gathers into the page. (An ease-in had a
 * dead first ~300 ms, scale 1.022 at 304 ms, and its blur came ~70 ms after the panel.)
 */
export const ZOOM_EASE = 'cubic-bezier(0.3, 0, 0.2, 1)';
export const SITE_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
/** Where the film's blur starts on the zoom's (eased) way: it grows over the rest, ahead of the panel. */
export const BLUR_FROM = 0.35;

/** The film: zoom (scale 1 → 1.35) with the blur (0 → 16 px) and a little dimming over its last 65%. */
export function filmZoom(): Keyframe[] {
  return [
    { transform: 'scale(1)', filter: 'blur(0px) brightness(1)' },
    { transform: 'scale(1.18)', filter: 'blur(0px) brightness(1)', offset: BLUR_FROM },
    { transform: 'scale(1.35)', filter: 'blur(16px) brightness(0.72)' },
  ];
}

/** The panel, out of the blur: from blur 12 px, 86% (around the tap point, its transform origin) and transparent, to sharp and full size. */
export function siteIn(): Keyframe[] {
  return [
    { opacity: 0, filter: 'blur(12px)', transform: 'scale(0.86)' },
    { opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' },
  ];
}

/** The panel, back into the blur as it leaves: smaller toward the tap point, then gone. It starts from `from` (its look right now) when given. */
export function siteOut(from?: { opacity: string; filter: string; transform: string }): Keyframe[] {
  return [
    from ? { ...from } : { opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' },
    { opacity: 0, filter: 'blur(10px)', transform: 'scale(0.9)' },
  ];
}

/** Where the zoom heads (a CSS transform-origin): the tap point kept on the view, else the view's centre. */
export function zoomOrigin(at: { x: number; y: number } | null, view: { width: number; height: number }): string {
  const x = at ? Math.min(Math.max(at.x, 0), view.width) : view.width / 2;
  const y = at ? Math.min(Math.max(at.y, 0), view.height) : view.height / 2;
  return `${Math.round(x)}px ${Math.round(y)}px`;
}
