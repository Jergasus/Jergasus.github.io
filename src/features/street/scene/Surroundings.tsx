'use client';

import { useMemo } from 'react';
import { Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { SHRINE_Z, TORII_Z, backgroundStalls } from '../dressing';
import { TIER_SETTINGS } from '../tier';
import type { Kit } from './kit';
import { withOutline } from './outline';
import { toonMaterial } from './toon';

type Tier = keyof typeof TIER_SETTINGS;

const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);
const turn = (rotationY: number) => new Quaternion().setFromAxisAngle(UP, rotationY);

/** Ground columns: [x, rotationY]. The tile's kerb runs along its -X edge. */
const GROUND_COLUMNS: readonly [number, number][] = [
  [-9, 0],
  [-5, 0],
  [-1, 0],
  [1, Math.PI],
  [5, Math.PI],
  [9, Math.PI],
];
const GROUND_FROM_Z = 6;
const TILE = 4;

/**
 * Everything around the stalls: the packed-earth street with its kerbs, the
 * second row of stall silhouettes fading into the fog, and the torii and the
 * shrine at the end (both kit pieces face +X, so they turn to face +z).
 */
export function Surroundings({ kit, tier, outline }: { kit: Kit; tier: Tier; outline: boolean }) {
  const count = TIER_SETTINGS[tier].backgroundStalls;
  const group = useMemo(() => {
    const root = new Group();
    root.name = 'surroundings';
    const material = toonMaterial();
    const m = new Matrix4();

    const rows = Math.ceil((GROUND_FROM_Z - (SHRINE_Z - 8)) / TILE);
    const ground = new InstancedMesh(kit.geometry.ground_tile, material, rows * GROUND_COLUMNS.length);
    ground.name = 'ground';
    for (let r = 0; r < rows; r++) {
      GROUND_COLUMNS.forEach(([x, rotationY], c) => {
        m.compose(new Vector3(x, 0, GROUND_FROM_Z - r * TILE), turn(rotationY), ONE);
        ground.setMatrixAt(r * GROUND_COLUMNS.length + c, m);
      });
    }
    root.add(ground);

    const placed = backgroundStalls(count);
    const background = new InstancedMesh(kit.geometry.bg_stall_silhouette, material, placed.length);
    background.name = 'background-stalls';
    placed.forEach(({ position, rotationY }, i) => {
      background.setMatrixAt(i, m.compose(new Vector3(...position), turn(rotationY), ONE));
    });
    root.add(background);

    const facing = turn(-Math.PI / 2);
    const torii = new Mesh(kit.geometry.torii, material);
    torii.name = 'torii';
    torii.position.set(0, 0, TORII_Z);
    torii.quaternion.copy(facing);
    const shrine = new Mesh(kit.geometry.shrine, material);
    shrine.name = 'shrine';
    shrine.position.set(0, 0, SHRINE_Z);
    shrine.quaternion.copy(facing);
    root.add(torii, shrine);

    if (outline) {
      withOutline(background, 0.02);
      withOutline(torii, 0.03);
      withOutline(shrine, 0.022);
    }
    return root;
  }, [kit, count, outline]);

  return <primitive object={group} />;
}
