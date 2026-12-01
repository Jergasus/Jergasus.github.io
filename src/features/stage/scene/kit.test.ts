import { describe, expect, it } from 'vitest';
import { forgetFailedLoads, loadGlb } from './kit';

describe('loadGlb', () => {
  it('keeps a failed load for this mount and retries it after forgetFailedLoads', async () => {
    const url = 'nowhere://shop.glb';
    const first = loadGlb(url);
    await expect(first).rejects.toBeTruthy();
    // Within one mount the same (rejected) promise comes back, so use() reaches the error boundary.
    expect(loadGlb(url)).toBe(first);
    forgetFailedLoads();
    const second = loadGlb(url);
    expect(second).not.toBe(first);
    await expect(second).rejects.toBeTruthy();
  });
});
