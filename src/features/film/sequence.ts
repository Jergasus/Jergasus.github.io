/*
 * The journey's frame sequence (spec §8g): Cycles frames scrubbed by the
 * scroll, Apple-style, on a canvas. Pure: what frame a position shows (and
 * the cross-fade to its neighbour), the order frames load in (the poster,
 * then every keyStride-th frame, then the rest around where the visitor is),
 * the fallback while a frame is missing, the manifest (the frame contract
 * shared with the art task) and the cover crop. JourneyPlayer.tsx draws it.
 *
 * The contract: `public/film/journey/{phone,desktop}/NNNN.avif` (4 digits
 * from 0000) and `public/film/journey/manifest.json`:
 *   { "version": 1, "phone": { width, height, count, poster, keyStride },
 *     "desktop": { ... }, "handoff": { "phone": { position, quaternion, fov },
 *     "desktop": { ... } } }
 */

export type Format = 'phone' | 'desktop';

export interface SequenceFormat {
  width: number;
  height: number;
  count: number;
  /** The first frame's path, relative to the manifest (the LCP poster). */
  poster: string;
  keyStride: number;
}

export interface HandoffPose {
  position: [number, number, number];
  quaternion: [number, number, number, number];
  /** Vertical fov (deg) at the frame's aspect. */
  fov: number;
}

export interface JourneyManifest {
  version: 1;
  phone: SequenceFormat;
  desktop: SequenceFormat;
  handoff: Record<Format, HandoffPose>;
}

/** Where the frames live (the animatic, for the owner's path gate, uses `/film/journey-animatic`). */
export const JOURNEY_BASE = '/film/journey';

/** A portrait view plays the phone frames, a landscape one the desktop frames (as timeline.ts layoutFor). */
export const formatFor = (aspect: number): Format => (aspect < 1 ? 'phone' : 'desktop');

export const frameUrl = (base: string, format: Format, i: number): string => `${base}/${format}/${String(i).padStart(4, '0')}.avif`;

/** The poster per format, as the page's HTML names it (the LCP-priority image): the manifest's `poster` must be this. */
export const POSTER: Readonly<Record<Format, string>> = { phone: 'phone/0000.avif', desktop: 'desktop/0000.avif' };

/* ---------------------------------------------------------------- the frame at a position */

export interface SequenceFrame {
  /** The frame under the position, the next one, and the next one's weight (the cross-fade): a × (1 - w) + b × w. */
  a: number;
  b: number;
  w: number;
}

/** The frame(s) for a sequence position s (0 the poster .. 1 the last frame). Pure: with `out` it fills it in place. */
export function sequenceFrame(s: number, count: number, out: SequenceFrame = { a: 0, b: 0, w: 0 }): SequenceFrame {
  const last = Math.max(count - 1, 0);
  const f = (s <= 0 ? 0 : s >= 1 ? 1 : s) * last;
  const a = Math.min(Math.floor(f), last);
  const w = f - a;
  out.a = a;
  // On a frame exactly, that frame alone (no neighbour to fade to).
  out.b = w > 0 ? Math.min(a + 1, last) : a;
  out.w = out.b === a ? 0 : w;
  return out;
}

/** One draw of the cross-fade: a frame at an opacity, source-over what is already there. */
export interface DrawOp {
  frame: number;
  alpha: number;
}

/**
 * How the canvas draws the frames on screen: the first opaque, then the second over it at its weight, so
 * the picture is a × (1 - w) + b × w. `b` < 0 (or w = 0): the first alone.
 */
export function drawOps(a: number, b: number, w: number): DrawOp[] {
  return b < 0 || w <= 0 || b === a ? [{ frame: a, alpha: 1 }] : [{ frame: a, alpha: 1 }, { frame: b, alpha: w }];
}

/* ---------------------------------------------------------------- loading */

/** The keyframes: every keyStride-th frame from the poster, and the last (the hand-off frame) always. */
export function keyframes(count: number, keyStride: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i += keyStride) out.push(i);
  if (count > 0 && out.at(-1) !== count - 1) out.push(count - 1);
  return out;
}

export const isKeyframe = (i: number, count: number, keyStride: number): boolean => i % keyStride === 0 || i === count - 1;

/** How many keyframes after the poster the opening waits for (the torii loader opens once they are in). */
export const READY_KEYS = 4;

/** The real load the opening waits for: the poster and the first keyframes. */
export const readyFrames = (count: number, keyStride: number): number[] => keyframes(count, keyStride).slice(0, READY_KEYS + 1);

/**
 * The next frame to load (`loaded[i]` non-zero once frame i is in, or asked
 * for), or -1 when all are: the poster, then the keyframes in order, then the
 * frame nearest `current` (the earlier one on a tie).
 */
export function nextToLoad(loaded: ArrayLike<number>, keyStride: number, current: number): number {
  const count = loaded.length;
  if (count === 0) return -1;
  if (!loaded[0]) return 0;
  for (let i = keyStride; i < count; i += keyStride) if (!loaded[i]) return i;
  if (!loaded[count - 1]) return count - 1;
  const c = Math.min(Math.max(Math.round(current), 0), count - 1);
  for (let d = 0; d < count; d++) {
    if (c - d >= 0 && !loaded[c - d]) return c - d;
    if (c + d < count && !loaded[c + d]) return c + d;
  }
  return -1;
}

/** The loaded frame nearest i (the earlier one on a tie), or -1 when none is. */
export function nearestLoaded(i: number, loaded: ArrayLike<number>): number {
  const count = loaded.length;
  for (let d = 0; d < count; d++) {
    if (i - d >= 0 && i - d < count && loaded[i - d]) return i - d;
    if (i + d >= 0 && i + d < count && loaded[i + d]) return i + d;
  }
  return -1;
}

/* ---------------------------------------------------------------- the manifest */

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec = (v: unknown, n: number): boolean => Array.isArray(v) && v.length === n && v.every(isNum);

function readFormat(v: unknown, name: string): SequenceFormat {
  const f = v as Partial<SequenceFormat> | null;
  if (!f || typeof f !== 'object') throw new Error(`manifest: no ${name}`);
  for (const key of ['width', 'height', 'count', 'keyStride'] as const) {
    const n = f[key];
    if (!isNum(n) || n < 1 || !Number.isInteger(n)) throw new Error(`manifest: ${name}.${key} must be a positive integer`);
  }
  if (typeof f.poster !== 'string' || !f.poster) throw new Error(`manifest: ${name}.poster`);
  return { width: f.width!, height: f.height!, count: f.count!, poster: f.poster, keyStride: f.keyStride! };
}

function readPose(v: unknown, name: string): HandoffPose {
  const p = v as Partial<HandoffPose> | null;
  if (!p || typeof p !== 'object' || !isVec(p.position, 3) || !isVec(p.quaternion, 4) || !isNum(p.fov)) throw new Error(`manifest: handoff.${name}`);
  return { position: p.position!, quaternion: p.quaternion!, fov: p.fov! };
}

/** Reads the manifest, or throws when it breaks the contract. */
export function parseManifest(json: unknown): JourneyManifest {
  const m = json as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || m.version !== 1) throw new Error('manifest: version 1 expected');
  const handoff = m.handoff as Record<string, unknown> | undefined;
  if (!handoff || typeof handoff !== 'object') throw new Error('manifest: no handoff');
  return {
    version: 1,
    phone: readFormat(m.phone, 'phone'),
    desktop: readFormat(m.desktop, 'desktop'),
    handoff: { phone: readPose(handoff.phone, 'phone'), desktop: readPose(handoff.desktop, 'desktop') },
  };
}

/* ---------------------------------------------------------------- drawing */

/** Where a frame of fw × fh lands to cover a view of vw × vh (object-fit: cover, centred). */
export function coverRect(fw: number, fh: number, vw: number, vh: number): { x: number; y: number; w: number; h: number } {
  const k = Math.max(vw / fw, vh / fh);
  const w = fw * k;
  const h = fh * k;
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
}
