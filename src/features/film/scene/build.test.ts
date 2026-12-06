import { Color, Mesh, Points, ShaderMaterial, Texture, Vector3, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { PIECE_NAMES } from '../timeline';
import { BUILD_BG, createBuild, type Rect } from './Build';

// Task 5c (spec §8i): Le Tigre's build is a brush sketch on washi, never the old blue blueprint.
const slices = Object.fromEntries(PIECE_NAMES.map((n, i) => [n, [0.1, 0.1 + i * 0.15, 0.9, 0.2 + i * 0.15] as Rect])) as Record<(typeof PIECE_NAMES)[number], Rect>;

function materials(o: Object3D): ShaderMaterial[] {
  const out: ShaderMaterial[] = [];
  o.traverse((x) => {
    const m = (x as Mesh | Points).material;
    if (m instanceof ShaderMaterial) out.push(m);
  });
  return out;
}

describe('the build is ink on washi', () => {
  const build = createBuild('desktop', { texture: new Texture(), slices });
  const all = materials(build.group);

  it('has no grid: no grid shader, no grid uniform', () => {
    expect(all.length).toBeGreaterThan(4);
    for (const m of all) {
      expect(m.fragmentShader).not.toMatch(/\bgrid\s*\(/);
      expect(Object.keys(m.uniforms)).not.toContain('uGrid');
    }
  });

  it('has no blueprint blue: no blue colour uniform, no blue constant in a shader', () => {
    const blue = (r: number, g: number, b: number) => b > r + 0.25 && b > g + 0.1;
    for (const m of all) {
      for (const u of Object.values(m.uniforms)) {
        // colours are a Color or a vec3 (a Vector3); a Vector4 here is a rectangle, not a colour
        const v: unknown = u.value;
        if (v instanceof Vector3 && !['uCam', 'uOrigin', 'uKey'].includes(Object.keys(m.uniforms).find((k) => m.uniforms[k] === u) ?? '')) expect(blue(v.x, v.y, v.z)).toBe(false);
        if (v instanceof Color) expect(blue(v.r, v.g, v.b)).toBe(false);
      }
      for (const [, r, g, b] of m.fragmentShader.matchAll(/vec3\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/g)) expect(blue(+r, +g, +b), m.fragmentShader.slice(0, 60)).toBe(false);
    }
  });

  it('stands on washi: its ground colour is paper, not night', () => {
    const c = BUILD_BG.clone().convertLinearToSRGB();
    expect(c.r).toBeGreaterThan(0.85);
    expect(c.b).toBeLessThan(c.r);
  });
});
