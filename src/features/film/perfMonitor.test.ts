import { describe, expect, it } from 'vitest';
import { createPerfMonitor } from './perfMonitor';

const run = (dtMs: number, totalMs: number) => {
  const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
  for (let t = 0; t < totalMs; t += dtMs) monitor.sample(dtMs);
  return monitor;
};

describe('perfMonitor', () => {
  it('asks for lite after a sustained run of 30 ms frames (33 fps), once past the warm-up', () => {
    expect(run(30, 1200 + 2500).shouldDowngrade()).toBe(true);
  });

  it('ignores the start-up burst: 10 × 100 ms frames, then smooth 16 ms frames', () => {
    const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
    for (let i = 0; i < 10; i++) monitor.sample(100);
    // Without a warm-up, this window (the burst plus ~1 s of smooth frames) averages 39 fps.
    for (let t = 0; t < 1100; t += 16) monitor.sample(16);
    expect(monitor.shouldDowngrade()).toBe(false);
  });

  it('ignores the burst after a resume (tab shown again, film back in view) too', () => {
    const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
    for (let t = 0; t < 3000; t += 16) monitor.sample(16);
    monitor.resume();
    for (let i = 0; i < 10; i++) monitor.sample(100);
    for (let t = 0; t < 1100; t += 16) monitor.sample(16);
    expect(monitor.shouldDowngrade()).toBe(false);
  });

  it('still asks for lite when a resume is followed by a sustained slow run', () => {
    const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
    monitor.resume();
    for (let t = 0; t < 4000; t += 30) monitor.sample(30);
    expect(monitor.shouldDowngrade()).toBe(true);
  });

  it('never asks at 16 ms frames (60 fps)', () => {
    expect(run(16, 10_000).shouldDowngrade()).toBe(false);
  });

  it('waits for the warm-up and a whole window before judging', () => {
    expect(run(30, 1200 + 1500).shouldDowngrade()).toBe(false);
  });

  it('forgives one long stall (a shader compile) among smooth frames', () => {
    const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
    for (let t = 0; t < 2000; t += 16) monitor.sample(16);
    monitor.sample(600);
    for (let t = 0; t < 2500; t += 16) monitor.sample(16);
    expect(monitor.shouldDowngrade()).toBe(false);
  });

  it('judges the latest window: a slow start that recovered is fine', () => {
    const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
    for (let t = 0; t < 2200; t += 30) monitor.sample(30);
    for (let t = 0; t < 3000; t += 16) monitor.sample(16);
    expect(monitor.shouldDowngrade()).toBe(false);
  });

  it('reports the frame rate of the window', () => {
    const monitor = run(20, 3000);
    expect(monitor.fps()).toBeCloseTo(50, 0);
  });
});
