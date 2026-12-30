import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { buildMotor } from './build-motor';

const dirs: string[] = [];
const outdir = () => { const dir = mkdtempSync(join(tmpdir(), 'motor-')); dirs.push(dir); return dir; };
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('buildMotor', () => {
  it('bundles the engine as one ES module with a hashed name, and says where in its manifest', async () => {
    const dir = outdir(), { main } = await buildMotor({ outdir: dir, e2e: false });
    expect(main).toMatch(/^\/caida\/motor\/main-[A-Z0-9]+\.js$/);
    expect(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))).toEqual({ main });
    expect(readdirSync(dir).sort()).toEqual([main.split('/').pop(), 'manifest.json'].sort());
  });
  it('the build that goes out has no test hooks, no process.env, and weighs what it should', async () => {
    const dir = outdir(), { main } = await buildMotor({ outdir: dir, e2e: false });
    const code = readFileSync(join(dir, main.split('/').pop() as string), 'utf8');
    expect(code).not.toMatch(/__caida|__paso|process\.env/);
    expect(gzipSync(code).length).toBeLessThan(40e3);
  });
  it('the test build has them', async () => {
    const dir = outdir(), { main } = await buildMotor({ outdir: dir, e2e: true });
    const code = readFileSync(join(dir, main.split('/').pop() as string), 'utf8');
    for (const hook of ['__caida', '__paso']) expect(code).toContain(hook);
  });
});
