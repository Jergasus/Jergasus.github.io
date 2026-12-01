/** Frames longer than this count as this long: one stall (a shader compile, a GC) is not a trend. */
const MAX_SAMPLE_MS = 100;
const CAPACITY = 512;

export interface PerfMonitor {
  /** One frame's duration, in ms. */
  sample(dtMs: number): void;
  /** True once a whole window ran below the threshold frame rate. */
  shouldDowngrade(): boolean;
  /** The frame rate over the current window (0 before any frame). */
  fps(): number;
}

/**
 * The runtime frame-rate monitor (spec §8b): the film drops to lite after
 * about `windowMs` below `threshold` fps. A fixed ring of frame times, no
 * allocation per sample.
 */
export function createPerfMonitor(opts: { threshold: number; windowMs: number }): PerfMonitor {
  const ring = new Float64Array(CAPACITY);
  let start = 0;
  let count = 0;
  let sum = 0;

  return {
    sample(dtMs) {
      const dt = Math.min(Math.max(dtMs, 0), MAX_SAMPLE_MS);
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
  };
}
