/*
 * Paints the sumi-e tree atlas (and the foreground bough's sheet) off the main thread (review 4d, I1: ~250 ms of canvas work on a desktop,
 * about a second on a phone). Posts back its pixels (RGBA, not premultiplied, top row first), transferred.
 */
import { BOUGH, drawBough, drawTreeAtlas, TREE_ATLAS } from './brushwork';

/** A stable marker the 3D budget test finds this worker's chunk by (a property name survives minifying). */
(self as unknown as { inkTreesWorker: boolean }).inkTreesWorker = true;

self.onmessage = (e: MessageEvent<{ seed: number }>) => {
  const c = new OffscreenCanvas(TREE_ATLAS.w, TREE_ATLAS.h);
  const g = c.getContext('2d')!;
  drawTreeAtlas(g, e.data.seed);
  const atlas = g.getImageData(0, 0, TREE_ATLAS.w, TREE_ATLAS.h).data.buffer;
  const b = new OffscreenCanvas(BOUGH.w, BOUGH.h);
  const bg = b.getContext('2d')!;
  drawBough(bg, 0, 0, BOUGH.w, BOUGH.h);
  const bough = bg.getImageData(0, 0, BOUGH.w, BOUGH.h).data.buffer;
  (self as unknown as Worker).postMessage({ atlas, bough }, [atlas, bough]);
};
