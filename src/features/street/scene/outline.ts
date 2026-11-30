import {
  BackSide,
  BufferAttribute,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  type BufferGeometry,
} from 'three';
import { injectMotion, type Motion } from './life/wind';
import { PALETTE } from './palette';

/**
 * Smoothed normals for the inverted hull, stored as `outlineNormal`. The kit
 * is flat-shaded (split normals at every edge), so pushing vertices along
 * their own normals would tear the hull open at the corners. Here every
 * vertex takes the average of the distinct normals at its position. Where
 * they cancel (both faces of a thin sheet) it keeps its own normal.
 */
export function computeOutlineNormals(geometry: BufferGeometry): BufferAttribute {
  const pos = geometry.getAttribute('position');
  const nrm = geometry.getAttribute('normal');
  const sums = new Map<string, { x: number; y: number; z: number; seen: Set<string> }>();
  const keys: string[] = new Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    keys[i] = key;
    const nx = nrm.getX(i);
    const ny = nrm.getY(i);
    const nz = nrm.getZ(i);
    const nKey = `${Math.round(nx * 50)},${Math.round(ny * 50)},${Math.round(nz * 50)}`;
    let sum = sums.get(key);
    if (!sum) {
      sum = { x: 0, y: 0, z: 0, seen: new Set() };
      sums.set(key, sum);
    }
    if (!sum.seen.has(nKey)) {
      sum.seen.add(nKey);
      sum.x += nx;
      sum.y += ny;
      sum.z += nz;
    }
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const s = sums.get(keys[i])!;
    let len = Math.hypot(s.x, s.y, s.z);
    let x = s.x;
    let y = s.y;
    let z = s.z;
    if (len < 1e-3) {
      x = nrm.getX(i);
      y = nrm.getY(i);
      z = nrm.getZ(i);
      len = Math.hypot(x, y, z) || 1;
    }
    out[i * 3] = x / len;
    out[i * 3 + 1] = y / len;
    out[i * 3 + 2] = z / len;
  }
  const attribute = new BufferAttribute(out, 3);
  geometry.setAttribute('outlineNormal', attribute);
  return attribute;
}

const materials = new Map<number, MeshBasicMaterial>();
const moving = new WeakMap<Motion, Map<number, MeshBasicMaterial>>();

/**
 * Ink hull material: back faces only, pushed out along `outlineNormal`; fogs
 * like the rest. With a `motion` (life/wind.ts), the hull gets the same
 * displacement as its mesh, applied after the push, so the line stays on.
 * One material per thickness and Motion (a Motion carries its own uniforms).
 */
export function outlineMaterial(thickness: number, motion?: Motion): MeshBasicMaterial {
  const cache = motion ? (moving.get(motion) ?? moving.set(motion, new Map()).get(motion)!) : materials;
  let material = cache.get(thickness);
  if (!material) {
    material = new MeshBasicMaterial({ color: PALETTE.ink, side: BackSide, fog: true });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uOutline = { value: thickness };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 outlineNormal;\nuniform float uOutline;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += outlineNormal * uOutline;');
      if (motion) injectMotion(shader, motion, false);
    };
    const key = motion ? `street-outline|${motion.key}` : 'street-outline';
    material.customProgramCacheKey = () => key;
    cache.set(thickness, material);
  }
  return material;
}

/**
 * Adds an inverted-hull ink outline as a child of `mesh` and returns it. It
 * shares the geometry (and, for an InstancedMesh, the instance matrices), so
 * it costs one draw call and no copies. A moving mesh passes its Motion, so
 * the hull moves with it (and an instanced hull follows its instances).
 */
export function withOutline<T extends Mesh>(mesh: T, thickness = 0.02, motion?: Motion): Mesh {
  const geometry = mesh.geometry;
  if (!geometry.getAttribute('outlineNormal')) computeOutlineNormals(geometry);
  const material = outlineMaterial(thickness, motion);
  let hull: Mesh;
  if (mesh instanceof InstancedMesh) {
    const instanced = new InstancedMesh(geometry, material, mesh.count);
    instanced.instanceMatrix = mesh.instanceMatrix;
    hull = instanced;
  } else {
    hull = new Mesh(geometry, material);
  }
  hull.name = `${mesh.name || 'mesh'}-outline`;
  hull.frustumCulled = mesh.frustumCulled;
  hull.raycast = () => {};
  hull.matrixAutoUpdate = false;
  mesh.add(hull);
  return hull;
}
