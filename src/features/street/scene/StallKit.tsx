'use client';

import { useMemo } from 'react';
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { stalls, type Stall, type StallTheme } from '@/content/stalls';
import { stallPlacement } from '../layout';
import type { Kit, KitAnchor, KitMesh } from './kit';
import { applyMotion, maskMotion, windMotion, type Motion } from './life/wind';
import { withOutline } from './outline';
import { NOREN_TINT, PALETTE } from './palette';
import { toonMaterial } from './toon';
import { ONE, turn } from './transform';

const PROP: Record<StallTheme, KitMesh> = {
  sweets: 'prop_sweets',
  games: 'prop_games',
  omikuji: 'prop_omikuji',
  ball: 'prop_ball',
  masks: 'prop_masks',
  closed: 'prop_closed_shutter',
};

const NOREN = ['anchor_noren_0', 'anchor_noren_1', 'anchor_noren_2', 'anchor_noren_3'] as const;

/** The noren ripple from the hang line down (shared with their ink hull). */
const RIPPLE = windMotion({ amplitude: 0.075, frequency: 1.7, anchor: 'top' });

/** Props that move: the masks sway on their pegs, the empty stall's curtain breathes. */
const PROP_MOTION: Partial<Record<StallTheme, Motion>> = {
  masks: maskMotion(),
  closed: windMotion({ amplitude: 0.06, frequency: 0.65, anchor: 'top' }),
};

/** World matrix of a stall (the kit faces +X; layout turns it to face the street). */
export function stallMatrix(stall: Stall): Matrix4 {
  const { position, rotationY } = stallPlacement(stall.id);
  return new Matrix4().compose(
    new Vector3(...position),
    turn(rotationY),
    ONE,
  );
}

/** World matrix of a stall-local point (`offset` in the kit's own space, metres). */
export function at(stall: Stall, local: Vector3, offset?: Vector3): Matrix4 {
  const p = local.clone();
  if (offset) p.add(offset);
  return stallMatrix(stall).multiply(new Matrix4().makeTranslation(p.x, p.y, p.z));
}

/** A stall's world position for a stall-local point (for lights and lanterns). */
export function stallPoint(stall: Stall, local: Vector3): Vector3 {
  return local.clone().applyMatrix4(stallMatrix(stall));
}

/** Stalls without a screen put their prop where the screen would stand, a little toward the middle. */
const NO_SCREEN_OFFSET = new Vector3(0, 0, 0.3);

/** Where a stall's counter prop stands (stall-local anchor and offset). */
export function propAnchor(stall: Stall): { anchor: KitAnchor; offset?: Vector3 } {
  if (stall.theme === 'closed') return { anchor: 'anchor_shutter' };
  if (stall.screen === 'none') return { anchor: 'anchor_screen', offset: NO_SCREEN_OFFSET };
  return { anchor: 'anchor_prop' };
}

const SIGN = { cell: 256, width: 0.84, height: 0.38 } as const;

/**
 * The roof signs: the stall numeral (一–五) in the self-hosted mincho on cream
 * paper. One canvas atlas, one cell per numbered stall. The font is the one the
 * HTML already loaded (--ff-kanji); if it never arrives the paper stays blank.
 */
function signTexture(numerals: readonly string[]): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = SIGN.cell * numerals.length;
  canvas.height = Math.round((SIGN.cell * SIGN.height) / SIGN.width);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const ctx = canvas.getContext('2d');
  if (!ctx) return texture;
  const paint = (family: string | null) => {
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!family) return;
    ctx.fillStyle = PALETTE.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(canvas.height * 0.78)}px ${family}`;
    numerals.forEach((n, i) => ctx.fillText(n, SIGN.cell * (i + 0.5), canvas.height * 0.53));
    texture.needsUpdate = true;
  };
  paint(null);
  const family = getComputedStyle(document.documentElement).getPropertyValue('--ff-kanji').trim();
  if (family && document.fonts) {
    document.fonts
      .load(`800 64px ${family}`, numerals.join(''))
      .then(() => paint(family))
      .catch(() => {});
  }
  return texture;
}

/** One quad per numbered stall, on its roof sign, UV-mapped into the atlas. */
function signMesh(kit: Kit): Mesh {
  const numbered = stalls.filter((s) => s.numeral);
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const base = kit.anchors.anchor_sign;
  numbered.forEach((stall, i) => {
    const m = stallMatrix(stall);
    const hw = SIGN.width / 2;
    const hh = SIGN.height / 2;
    // The sign face looks down +X in kit space, just proud of the paper.
    const corners = [
      [0, -hh, hw],
      [0, -hh, -hw],
      [0, hh, -hw],
      [0, hh, hw],
    ].map(([x, y, z]) => new Vector3(base.x + 0.006 + x, base.y + y, base.z + z).applyMatrix4(m));
    const u0 = i / numbered.length;
    const u1 = (i + 1) / numbered.length;
    for (const c of corners) positions.push(c.x, c.y, c.z);
    uvs.push(u0, 0, u1, 0, u1, 1, u0, 1);
    const o = i * 4;
    index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const material = new MeshBasicMaterial({
    map: signTexture(numbered.map((s) => s.numeral!)),
    color: new Color(0.92, 0.86, 0.74),
    fog: true,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'stall-signs';
  return mesh;
}

/**
 * The six hero stalls: one instanced yatai, the noren tinted per theme, each
 * stall's prop and the numeral signs (the screens are Screens.tsx). Everything
 * inked. The noren ripple, the masks sway and the empty stall's curtain
 * breathes (life/wind.ts); the rest of each stall's life is life/StallLife.tsx.
 */
export function StallKit({ kit, outline }: { kit: Kit; outline: boolean }) {
  const group = useMemo(() => {
    const root = new Group();
    root.name = 'stalls';
    const kitMaterial = toonMaterial();

    const yatai = new InstancedMesh(kit.geometry.yatai_base, kitMaterial, stalls.length);
    yatai.name = 'yatai';
    stalls.forEach((stall, i) => yatai.setMatrixAt(i, stallMatrix(stall)));
    root.add(yatai);

    // Noren: four panels on every stall that is open. Own material, so the
    // wind ripples them from the hang line down without touching the rigid kit.
    const open = stalls.filter((s) => s.theme !== 'closed');
    const noren = new InstancedMesh(kit.geometry.noren_panel, applyMotion(toonMaterial(), RIPPLE), open.length * NOREN.length);
    noren.name = 'noren';
    const tint = new Color();
    open.forEach((stall, s) => {
      tint.set(NOREN_TINT[stall.theme]);
      NOREN.forEach((anchor, k) => {
        const i = s * NOREN.length + k;
        noren.setMatrixAt(i, at(stall, kit.anchors[anchor]));
        noren.setColorAt(i, tint);
      });
    });
    root.add(noren);

    const props: { mesh: Mesh; motion?: Motion }[] = [];
    for (const stall of stalls) {
      const { anchor, offset } = propAnchor(stall);
      const motion = PROP_MOTION[stall.theme];
      const material = motion ? applyMotion(toonMaterial(), motion) : toonMaterial();
      const prop = new Mesh(kit.geometry[PROP[stall.theme]], material);
      prop.name = `prop-${stall.id}`;
      prop.matrixAutoUpdate = false;
      prop.matrix.copy(at(stall, kit.anchors[anchor], offset));
      props.push({ mesh: prop, motion });
      root.add(prop);
    }

    root.add(signMesh(kit));

    if (outline) {
      withOutline(yatai, 0.018);
      withOutline(noren, 0.01, RIPPLE);
      for (const { mesh, motion } of props) withOutline(mesh, 0.012, motion);
    }
    return root;
  }, [kit, outline]);

  return <primitive object={group} />;
}
