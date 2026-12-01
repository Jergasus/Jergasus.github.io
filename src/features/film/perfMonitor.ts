/** Frames longer than this count as this long: one stall (a shader compile, a GC) is not a trend. */
const MAX_SAMPLE_MS = 100;
const CAPACITY = 512;
/** Frame time ignored after the start and after every resume: first frames (shader compiles, uploads) are not a trend. */
const WARM_UP_MS = 1200;

export interface PerfMonitor {
  /** One frame's duration, in ms. */
  sample(dtMs: number): void;
  /** True once a whole window ran below the threshold frame rate. */
  shouldDowngrade(): boolean;
  /** The frame rate over the current window (0 before any frame). */
  fps(): number;
  /** The loop starts drawing again (tab shown, film back in view): forget the window and warm up again. */
  resume(): void;
}

/**
 * The runtime frame-rate monitor (spec §8b): the film drops to lite after
 * about `windowMs` below `threshold` fps. It ignores the first ~1.2 s after
 * the start and after every resume. A fixed ring of frame times, no
 * allocation per sample.
 */
export function createPerfMonitor(opts: { threshold: number; windowMs: number; warmUpMs?: number }): PerfMonitor {
  const ring = new Float64Array(CAPACITY);
  const warmUp = opts.warmUpMs ?? WARM_UP_MS;
  let start = 0;
  let count = 0;
  let sum = 0;
  let skip = warmUp;

  return {
    sample(dtMs) {
      const dt = Math.min(Math.max(dtMs, 0), MAX_SAMPLE_MS);
      if (skip > 0) {
        skip -= dt;
        return;
      }
      if (count === CAPACITY) {
        sum -= ring[start];
        start = (start + 1) % CAPACITY;
        count--;
      }
      ring[(start + count) % CAPACITY] = dt;
      count++;
      sum += dt;
      // Keep just one window: drop the oldest frames while the rest still covers it.
      while (count > 1 && sum - ring[start] >= opts.windowMs) {
        sum -= ring[start];
        start = (start + 1) % CAPACITY;
        count--;
      }
    },
    shouldDowngrade() {
      if (sum < opts.windowMs) return false;
      return (count * 1000) / sum < opts.threshold;
    },
    fps() {
      return sum > 0 ? (count * 1000) / sum : 0;
    },
    resume() {
      start = 0;
      count = 0;
      sum = 0;
      skip = warmUp;
    },
  };
}
