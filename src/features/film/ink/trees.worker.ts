/*
 * Paints the sumi-e tree atlas off the main thread (review 4d, I1: ~250 ms of canvas work on a desktop,
 * about a second on a phone). Posts back its pixels (RGBA, not premultiplied, top row first), transferred.
 */
import { drawTreeAtlas, TREE_ATLAS } from './brushwork';

self.onmessage = (e: MessageEvent<{ seed: number }>) => {
  const c = new OffscreenCanvas(TREE_ATLAS.w, TREE_ATLAS.h);
  const g = c.getContext('2d')!;
  drawTreeAtlas(g, e.data.seed);
  const { data } = g.getImageData(0, 0, TREE_ATLAS.w, TREE_ATLAS.h);
  (self as unknown as Worker).postMessage(data.buffer, [data.buffer]);
};
