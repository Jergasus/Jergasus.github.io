/*
 * Where the real site opens (owner, 2026-12-01, Igloo style): the film's zoom
 * and blur carry on into a near full screen panel, and the client's site lays
 * out at that size, in its own responsive layout (a desktop visitor sees the
 * desktop site). On a phone (upright or on its side) it is the whole screen; on a tablet or a desktop
 * a centred panel of min(94vw, 1600px) × 90vh over the blurred film.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type LiveMode = 'full' | 'panel';

export interface Panel extends Box {
  mode: LiveMode;
}

/** Narrower than this (CSS px) is a phone: the site opens full screen. */
export const PHONE_MAX_WIDTH = 768;
/** Lower than this (CSS px) is a phone on its side: full screen too (a panel would leave it a strip). */
export const PHONE_MAX_HEIGHT = 500;
/** The panel's share of the view and its widest (CSS px). */
export const PANEL = { width: 0.94, height: 0.9, maxWidth: 1600 } as const;

export function livePanel(view: { width: number; height: number }): Panel {
  if (view.width < PHONE_MAX_WIDTH || view.height < PHONE_MAX_HEIGHT) return { mode: 'full', x: 0, y: 0, width: view.width, height: view.height };
  const width = Math.min(PANEL.width * view.width, PANEL.maxWidth);
  const height = PANEL.height * view.height;
  return { mode: 'panel', x: (view.width - width) / 2, y: (view.height - height) / 2, width, height };
}

/** The panel's transform origin (CSS): the tap point in its own box, kept on it; its centre when nothing was tapped. */
export function panelOrigin(at: { x: number; y: number } | null, panel: Box): string {
  const x = at ? Math.min(Math.max(at.x - panel.x, 0), panel.width) : panel.width / 2;
  const y = at ? Math.min(Math.max(at.y - panel.y, 0), panel.height) : panel.height / 2;
  return `${Math.round(x)}px ${Math.round(y)}px`;
}
