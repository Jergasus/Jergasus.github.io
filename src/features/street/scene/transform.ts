import { Quaternion, Vector3 } from 'three';

/** World up (+y). Shared, never mutate. */
export const UP = new Vector3(0, 1, 0);
/** Unit scale. Shared, never mutate. */
export const ONE = new Vector3(1, 1, 1);

/** A turn about +y: kit pieces face +X and turn to face the street. */
export function turn(rotationY: number): Quaternion {
  return new Quaternion().setFromAxisAngle(UP, rotationY);
}
