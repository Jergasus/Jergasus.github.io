import { describe, expect, it } from 'vitest';
import { createPerfMonitor } from './perfMonitor';

const run = (dtMs: number, totalMs: number) => {
  const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
  for (let t = 0; t < totalMs; t += dtMs) monitor.sample(dtMs);
  return monitor;
};

describe('perfMonitor', () => {
  it('asks for lite after 2.5 s of 30 ms frames (33 fps)', () => {
    expect(run(30, 2500).shouldDowngrade()).toBe(true);
  });

  it('never asks at 16 ms frames (60 fps)', () => {
    expect(run(16, 10_000).shouldDowngrade()).toBe(false);
  });

  it('waits for a whole window before judging', () => {
    expect(run(30, 1500).shouldDowngrade()).toBe(false);
  });

  it('forgives one long stall (a shader compile) among smooth frames', () => {
    const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
    monitor.sample(600);
    for (let t = 0; t < 2500; t += 16) monitor.sample(16);
    expect(monitor.shouldDowngrade()).toBe(false);
  });

  it('judges the latest window: a slow start that recovered is fine', () => {
    const monitor = createPerfMonitor({ threshold: 40, windowMs: 2000 });
    for (let t = 0; t < 1000; t += 30) monitor.sample(30);
    for (let t = 0; t < 3000; t += 16) monitor.sample(16);
    expect(monitor.shouldDowngrade()).toBe(false);
  });

  it('reports the frame rate of the window', () => {
    const monitor = run(20, 3000);
    expect(monitor.fps()).toBeCloseTo(50, 0);
  });
});
