'use client';

import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Matrix4, Vector3 } from 'three';
import { stalls } from '@/content/stalls';
import { projectToScreen } from '../projection';
import { streetState } from '../state';
import type { Kit } from './kit';
import { stallPoint } from './StallKit';

const NOREN = ['anchor_noren_0', 'anchor_noren_1', 'anchor_noren_2', 'anchor_noren_3'] as const;

/**
 * Each stall's label anchor: the top centre of its noren (the mean of the four
 * hang-line anchors), in world space. Computed once; the matrices never change.
 */
function anchorPoints(kit: Kit) {
  const local = new Vector3();
  for (const name of NOREN) local.add(kit.anchors[name]);
  local.divideScalar(NOREN.length);
  return stalls.map((stall) => ({ id: stall.id, world: stallPoint(stall, local) }));
}

/**
 * Projects the label anchors with the camera into `streetState.labels` every
 * frame; the DOM overlay (Labels.tsx) only moves its elements. It subscribes
 * after the CameraRig, so it sees this frame's pose. Allocation-free.
 */
export function LabelAnchors({ kit }: { kit: Kit }) {
  const points = useMemo(() => anchorPoints(kit), [kit]);
  const viewProjection = useMemo(() => new Matrix4(), []);

  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    for (const { id, world } of points) {
      projectToScreen(streetState.labels[id], world.x, world.y, world.z, viewProjection.elements, size.width, size.height);
    }
  });

  return null;
}
