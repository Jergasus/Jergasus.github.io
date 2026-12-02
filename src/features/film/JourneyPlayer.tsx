'use client';

import { useEffect, useRef } from 'react';
import { GL_HIDDEN, JOURNEY_READY } from './events';
import { handoffFromPose, setHandoff } from './plaza';
import { JOURNEY_BASE, coverRect, drawOps, formatFor, frameUrl, nearestLoaded, nextToLoad, parseManifest, readyFrames, sequenceFrame, type Format, type JourneyManifest } from './sequence';
import { filmState } from './state';

/*
 * The journey's player (spec §8g): a canvas over the poster that shows the
 * frame for the film's sequence position (filmState.frame.seq, a function of
 * p), cross-faded with its neighbour. Frames load progressively (the poster,
 * then every keyStride-th frame, then the rest, nearest the view first), each
 * kept as its compressed bytes and decoded with createImageBitmap when it is
 * needed (a small cache of decoded frames around the view: a phone cannot
 * hold hundreds of decoded frames). While a frame is missing, the nearest
 * decoded one stands in. The canvas is at most DPR 1.5. Once the real-time
 * canvas is over it (the hand-off, a story), it stops drawing.
 *
 * `?journey=animatic` plays the art task's animatic (public/film/journey-animatic) for the path gate.
 */

/** The opening never waits longer than this for its frames (a stalled request): the film opens on the poster (ms). */
export const READY_CAP_MS = 6000;

const DPR_MAX = 1.5;
/** Frames downloading at once. */
const PARALLEL = 4;
/** Decoded frames kept (besides the poster and the hand-off frame), around where the visitor is. */
const DECODED = 12;
/** Decoded ahead and behind the frame on screen, so a scroll finds them ready. */
const LOOKAHEAD = 3;

/** The film plays (Film.tsx decides the tier on mount, after its children's effects: hence the next frame). */
const playing = () => {
  const stage = document.documentElement.dataset.stage;
  return stage === 'pending' || stage === 'ready';
};

export function JourneyPlayer() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: true });
    if (!canvas || !ctx) return;
    const journey = filmState.journey;
    const base = new URLSearchParams(location.search).get('journey') === 'animatic' ? '/film/journey-animatic' : JOURNEY_BASE;
    let alive = true;
    let raf = 0;
    let manifest: JourneyManifest | null = null;
    let run: ReturnType<typeof startFormat> | null = null;

    const announceReady = () => {
      if (journey.readyAt >= 0) return;
      journey.readyAt = performance.now();
      window.dispatchEvent(new Event(JOURNEY_READY));
    };

    /** One format's frames: their bytes, their decoded bitmaps, the download pump and the decode queue. */
    function startFormat(format: Format, m: JourneyManifest) {
      const spec = m[format];
      const count = spec.count;
      const abort = new AbortController();
      const asked = new Uint8Array(count);
      const bytes: (Blob | null)[] = new Array(count).fill(null);
      const decoded = new Uint8Array(count);
      const bitmaps = new Map<number, ImageBitmap>();
      const decoding = new Set<number>();
      const used = new Map<number, number>();
      const ready = readyFrames(count, spec.keyStride);
      const pinned = new Set([0, count - 1]);
      let inFlight = 0;
      let current = 0;
      let tick = 0;
      journey.format = format;
      journey.count = count;
      journey.loaded = 0;
      journey.asked = [];

      const pump = () => {
        while (alive && inFlight < PARALLEL) {
          const i = nextToLoad(asked, spec.keyStride, current);
          if (i < 0) return;
          asked[i] = 1;
          journey.asked.push(i);
          inFlight++;
          fetch(frameUrl(base, format, i), { signal: abort.signal, priority: ready.includes(i) ? 'high' : 'low' } as RequestInit)
            .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
            .then((blob) => {
              bytes[i] = blob;
              journey.loaded++;
              // The poster and the frames the first stretch needs are decoded as they arrive.
              if (pinned.has(i) || ready.includes(i)) decode(i);
              if (ready.every((k) => bytes[k])) announceReady();
            })
            .catch(() => {
              // A frame that fails stays missing (its neighbours stand in); the poster failing still opens the film.
              if (ready.includes(i)) announceReady();
            })
            .finally(() => {
              inFlight--;
              pump();
            });
        }
      };

      const decode = (i: number) => {
        const blob = bytes[i];
        if (!blob || decoded[i] || decoding.has(i)) return;
        decoding.add(i);
        createImageBitmap(blob)
          .then((bitmap) => {
            if (!alive || abort.signal.aborted) return bitmap.close();
            bitmaps.set(i, bitmap);
            decoded[i] = 1;
            used.set(i, ++tick);
            evict();
            changed = true;
          })
          .catch(() => undefined)
          .finally(() => decoding.delete(i));
      };

      /** Keeps the decoded frames to the cache's size: the least recently drawn go first, never the poster or the hand-off frame. */
      const evict = () => {
        let extra = bitmaps.size - DECODED - pinned.size;
        if (extra <= 0) return;
        // Only frames that are decoded: `used` also stamps frames still waiting for their decode.
        const order = [...used.entries()].filter(([i]) => bitmaps.has(i) && !pinned.has(i)).sort((a, b) => a[1] - b[1]);
        for (const [i] of order) {
          if (extra <= 0) break;
          if (Math.abs(i - current) <= LOOKAHEAD) continue;
          bitmaps.get(i)?.close();
          bitmaps.delete(i);
          used.delete(i);
          decoded[i] = 0;
          extra--;
        }
      };

      pump();
      return {
        spec,
        count,
        decoded,
        bitmaps,
        /** Asks for what the view needs: the frame(s) on screen, a few around them, and the download order around it. */
        need(a: number, b: number) {
          if (a !== current) {
            current = a;
            pump();
          }
          for (let i = Math.max(a - LOOKAHEAD, 0); i <= Math.min(b + LOOKAHEAD, count - 1); i++) decode(i);
          used.set(a, ++tick);
          used.set(b, ++tick);
        },
        stop() {
          abort.abort();
          for (const bm of bitmaps.values()) bm.close();
          bitmaps.clear();
        },
      };
    }

    const frame = { a: 0, b: 0, w: 0 };
    const size = { w: 0, h: 0 };
    let changed = true;
    let lastKey = '';
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (w !== canvas.width || h !== canvas.height) {
        canvas.width = w;
        canvas.height = h;
      }
      size.w = w;
      size.h = h;
      changed = true;
      // A rotated phone plays the other format.
      const format = formatFor(window.innerWidth / Math.max(window.innerHeight, 1));
      if (manifest && run && format !== journey.format) {
        run.stop();
        run = startFormat(format, manifest);
      }
    };

    /** The draw loop runs only while this canvas can show: it rests under the real-time one (GL_HIDDEN wakes it). */
    const wake = () => {
      if (!alive || raf) return;
      raf = requestAnimationFrame(draw);
    };
    const draw = () => {
      raf = 0;
      // Under the real-time canvas nothing of this one shows.
      if (filmState.glShown) {
        lastKey = '';
        return;
      }
      raf = requestAnimationFrame(draw);
      if (!run) return;
      const r = run;
      sequenceFrame(filmState.frame.seq, r.count, frame);
      r.need(frame.a, frame.b);
      const shownA = r.decoded[frame.a] ? frame.a : nearestLoaded(frame.a, r.decoded);
      if (shownA < 0) return;
      const shownB = frame.w > 0 && frame.b !== shownA && r.decoded[frame.b] ? frame.b : -1;
      const key = `${shownA}:${shownB}:${shownB >= 0 ? frame.w.toFixed(3) : 0}:${size.w}x${size.h}`;
      if (key === lastKey && !changed) return;
      lastKey = key;
      changed = false;
      const rect = coverRect(r.spec.width, r.spec.height, size.w, size.h);
      for (const op of drawOps(shownA, shownB, frame.w)) {
        ctx.globalAlpha = op.alpha;
        ctx.drawImage(r.bitmaps.get(op.frame)!, rect.x, rect.y, rect.w, rect.h);
      }
      ctx.globalAlpha = 1;
      const d = journey.drawn;
      d.a = frame.a;
      d.b = frame.b;
      d.w = frame.w;
      d.shownA = shownA;
      d.shownB = shownB;
      journey.draws++;
      if (!canvas.hasAttribute('data-drawn')) canvas.setAttribute('data-drawn', '');
    };

    /** A stalled request (the manifest's, a frame's: none has a timeout of its own) never keeps the dark ground over the poster. */
    let cap = 0;
    const begin = () => {
      if (!alive || !playing()) return;
      cap = window.setTimeout(announceReady, READY_CAP_MS);
      fetch(`${base}/manifest.json`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((json) => {
          if (!alive) return;
          manifest = parseManifest(json);
          journey.manifest = manifest;
          // The manifest is the hand-off's truth: the plaza's camera takes its last frame's camera, and a camera
          // the plaza was not baked for is flagged (its plate would not line up).
          let same = true;
          for (const [format, layout] of [['phone', 'mobile'], ['desktop', 'desktop']] as const) {
            const f = manifest[format];
            same = setHandoff(layout, handoffFromPose(manifest.handoff[format], [f.width, f.height])) && same;
          }
          journey.handoffMismatch = !same;
          resize();
          run = startFormat(formatFor(window.innerWidth / Math.max(window.innerHeight, 1)), manifest);
        })
        .catch(() => {
          // No frames: the poster stays, and the film still opens (the plaza waits at the end).
          journey.failed = true;
          announceReady();
        });
      resize();
      wake();
      window.addEventListener('resize', resize);
      window.addEventListener(GL_HIDDEN, wake);
      window.addEventListener('scroll', wake, { passive: true });
    };
    const first = requestAnimationFrame(begin);
    return () => {
      alive = false;
      window.clearTimeout(cap);
      cancelAnimationFrame(first);
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener(GL_HIDDEN, wake);
      window.removeEventListener('scroll', wake);
      run?.stop();
      run = null;
      canvas.removeAttribute('data-drawn');
    };
  }, []);

  return <canvas ref={canvasRef} data-journey-canvas className="journey__canvas" aria-hidden="true" />;
}
