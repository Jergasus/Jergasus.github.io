'use client';

import { useMemo } from 'react';
import { Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { stalls, type Stall, type StallTheme } from '@/content/stalls';
import { SHRINE_Z } from '../../dressing';
import type { Kit } from '../kit';
import { withOutline } from '../outline';
import { at, propAnchor } from '../StallKit';
import { toonMaterial } from '../toon';
import { ONE, UP, turn } from '../transform';
import { applyMotion, ballMotion, fishMotion, windMotion } from './wind';

/*
 * Stall-local spots (three.js axes, metres) for each stall's idle life, read
 * off art/blender/build_street.py (Blender (x, y, z) is three (x, z, -y)).
 */

/** The games tub's centre at the water line, prop-local: the fish swim just breaking the surface. */
export const TUB = new Vector3(0, 0.128, 0.12);
/** Goldfish: radius (m), angular speed (rad/s; the sign is the way round), phase. */
const FISH: readonly [number, number, number][] = [
  [0.085, 0.95, 0.4],
  [0.135, -0.72, 2.1],
  [0.175, 0.56, 4.0],
  [0.205, -0.47, 5.3],
];

/** Omikuji strings, prop-local: their heights, and the run along the frame (z). */
const STRINGS = [0.42, 0.72] as const;
const PAPERS_PER_STRING = 6;

/** The ball bounces on the counter between the screen and the target easel, stall-local. */
export const BALL_SPOT = new Vector3(-0.14, 1.0, 0.3);

/** The incense burner, 3.3 m before the shrine on the path (as in the Blender preview). */
export const INCENSE = new Vector3(0, 0, SHRINE_Z + 3.3);
/** Where the incense sticks smoulder, above the burner's origin. */
export const INCENSE_TIPS = new Vector3(0, 0.8, 0);

const stallOf = (theme: StallTheme): Stall | undefined => stalls.find((s) => s.theme === theme);

/** A stall's prop origin as a world matrix (the same spot StallKit puts the prop on). */
export function propMatrix(kit: Kit, stall: Stall): Matrix4 {
  const { anchor, offset } = propAnchor(stall);
  return at(stall, kit.anchors[anchor], offset);
}

/** Seeded jitter for the papers (no Math.random: the street is the same on every load). */
const jitter = (i: number, k: number) => {
  const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * The stalls' own idle life (spec §8.4), all moved in vertex shaders by the
 * shared clock (wind.ts): goldfish circling QuestDay's tub, omikuji papers
 * fluttering on SakurAI's strings, a ball bouncing at Rally Voley, and the
 * incense burner before the shrine (its smoke is Steam.tsx). The masks and
 * the shutter move in StallKit.tsx; glints and steam are particles.
 */
export function StallLife({ kit, outline }: { kit: Kit; outline: boolean }) {
  const group = useMemo(() => {
    const root = new Group();
    root.name = 'stall-life';
    const m = new Matrix4();
    const q = new Quaternion();
    const p = new Vector3();

    const games = stallOf('games');
    if (games) {
      const fish = fishMotion();
      const geometry = kit.geometry.goldfish;
      const school = new InstancedMesh(geometry.clone(), applyMotion(toonMaterial(), fish), FISH.length);
      school.name = 'goldfish';
      const tub = propMatrix(kit, games).multiply(new Matrix4().makeTranslation(TUB.x, TUB.y, TUB.z));
      const params = new Float32Array(FISH.length * 3);
      FISH.forEach((f, i) => {
        school.setMatrixAt(i, tub);
        params.set(f, i * 3);
      });
      school.geometry.setAttribute('aFish', new InstancedBufferAttribute(params, 3));
      school.frustumCulled = false;
      if (outline) withOutline(school, 0.004, fish);
      root.add(school);
    }

    const omikuji = stallOf('omikuji');
    if (omikuji) {
      const flutter = windMotion({ amplitude: 0.03, frequency: 2.6, anchor: 'top' });
      const count = STRINGS.length * PAPERS_PER_STRING;
      const papers = new InstancedMesh(kit.geometry.omikuji_paper, applyMotion(toonMaterial(), flutter), count);
      papers.name = 'omikuji-papers';
      const base = propMatrix(kit, omikuji);
      let i = 0;
      STRINGS.forEach((y, s) => {
        for (let k = 0; k < PAPERS_PER_STRING; k++) {
          const z = -0.38 + ((k + 0.5) / PAPERS_PER_STRING) * 0.76 + (jitter(k, s) - 0.5) * 0.04;
          q.setFromAxisAngle(UP, (jitter(s, k + 3) - 0.5) * 0.9);
          p.set(0, y, z);
          papers.setMatrixAt(i++, m.copy(base).multiply(new Matrix4().compose(p, q, ONE)));
        }
      });
      if (outline) withOutline(papers, 0.0035, flutter);
      root.add(papers);
    }

    const ballStall = stallOf('ball');
    if (ballStall) {
      const bounce = ballMotion();
      const ball = new Mesh(kit.geometry.ball, applyMotion(toonMaterial(), bounce));
      ball.name = 'ball';
      ball.matrixAutoUpdate = false;
      ball.matrix.copy(at(ballStall, BALL_SPOT));
      // The shader lifts it off its origin: never cull on the resting bounds.
      ball.frustumCulled = false;
      if (outline) withOutline(ball, 0.008, bounce);
      root.add(ball);
    }

    const incense = new Mesh(kit.geometry.incense, toonMaterial());
    incense.name = 'incense';
    incense.position.copy(INCENSE);
    incense.quaternion.copy(turn(-Math.PI / 2));
    if (outline) withOutline(incense, 0.012);
    root.add(incense);
    return root;
  }, [kit, outline]);

  return <primitive object={group} />;
}
