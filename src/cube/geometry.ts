import {
  CORNER_FACELETS,
  EDGE_FACELETS,
  FACE_OFFSET,
  FACELET_COUNT,
  FACE_CENTER_INDICES,
} from './constants';
import { FACES, type CubieCube, type Face, type Vec3 } from './types';

/**
 * 3D geometry of the facelet model.
 *
 * Coordinates: x to the right (R), y up (U), z towards the front (F); the
 * cube spans -1..1 on each axis. Each facelet has an integer lattice position
 * and an outward unit normal. A clockwise quarter turn of a face is a
 * rotation by -90 degrees about that face's outward normal.
 */
export type Axis = 'x' | 'y' | 'z';

export interface FaceletGeometry {
  readonly index: number;
  readonly face: Face;
  readonly row: number;
  readonly col: number;
  /** Lattice position of the sticker's cubie, components in {-1, 0, 1}. */
  readonly position: Vec3;
  readonly normal: Vec3;
}

function geometryFor(face: Face, row: number, col: number): { position: Vec3; normal: Vec3 } {
  switch (face) {
    case 'U':
      // Net: top row touches B, bottom row touches F; columns run left to right.
      return { position: [col - 1, 1, row - 1], normal: [0, 1, 0] };
    case 'D':
      // Net: top row touches F, bottom row touches B.
      return { position: [col - 1, -1, 1 - row], normal: [0, -1, 0] };
    case 'F':
      return { position: [col - 1, 1 - row, 1], normal: [0, 0, 1] };
    case 'B':
      // Drawn as seen from behind, so screen-right is world -x.
      return { position: [1 - col, 1 - row, -1], normal: [0, 0, -1] };
    case 'R':
      // Screen-right on R is towards the back (world -z).
      return { position: [1, 1 - row, 1 - col], normal: [1, 0, 0] };
    case 'L':
      // Screen-right on L is towards the front (world +z).
      return { position: [-1, 1 - row, col - 1], normal: [-1, 0, 0] };
  }
}

/** The 54 facelets in canonical order, each with its 3D position and normal. */
export const FACELET_GEOMETRY: readonly FaceletGeometry[] = FACES.flatMap((face) =>
  Array.from({ length: 9 }, (_, offset) => {
    const row = Math.floor(offset / 3);
    const col = offset % 3;
    return {
      index: FACE_OFFSET[face] + offset,
      face,
      row,
      col,
      ...geometryFor(face, row, col),
    };
  }),
);

const FACE_INDEX_BY_KEY: ReadonlyMap<string, number> = new Map(
  FACELET_GEOMETRY.map((f) => [`${f.position.join(',')}|${f.normal.join(',')}`, f.index]),
);

function vectorKey(position: Vec3, normal: Vec3): string {
  return `${position.join(',')}|${normal.join(',')}`;
}

/**
 * Facelet index at a lattice position facing a given outward normal, or
 * `undefined` if that position/normal pair is not a sticker (e.g. an inner
 * cubie face).
 */
export function faceletIndexAt(position: Vec3, normal: Vec3): number | undefined {
  return FACE_INDEX_BY_KEY.get(vectorKey(position, normal));
}

/**
 * Rotate a lattice vector a quarter turn about a positive coordinate axis.
 * `direction = 1` is clockwise when looking from the positive end of the axis
 * towards the origin (e.g. R, U, F); `direction = -1` is the opposite turn
 * (e.g. L, D, B).
 */
export function rotateVector(v: Vec3, axis: Axis, direction: 1 | -1): Vec3 {
  const [x, y, z] = v;
  if (axis === 'x') {
    return direction === 1 ? [x, z, -y] : [x, -z, y];
  }
  if (axis === 'y') {
    return direction === 1 ? [-z, y, x] : [z, y, -x];
  }
  return direction === 1 ? [y, -x, z] : [-y, x, z];
}

const AXIS_INDEX: Record<Axis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };

/**
 * Derive a cubie move table purely from the 3D facelet geometry.
 *
 * @param axis        Axis of rotation.
 * @param direction   1 = clockwise seen from the positive end of `axis`.
 * @param layer       Layer coordinate along the axis (-1, 0 or 1), or
 *                    `null` to rotate the whole cube (a cube rotation).
 */
export function buildCubieMoveFromGeometry(
  axis: Axis,
  direction: 1 | -1,
  layer: -1 | 0 | 1 | null,
): CubieCube {
  const axisIndex = AXIS_INDEX[axis];
  // sourceToTarget[s] = facelet that ends up holding source facelet s.
  const sourceToTarget = new Array<number>(FACELET_COUNT);
  const targetToSource = new Array<number>(FACELET_COUNT);

  for (const facelet of FACELET_GEOMETRY) {
    const inLayer = layer === null || facelet.position[axisIndex] === layer;
    const targetPosition = inLayer ? rotateVector(facelet.position, axis, direction) : facelet.position;
    const targetNormal = inLayer ? rotateVector(facelet.normal, axis, direction) : facelet.normal;
    const target = faceletIndexAt(targetPosition, targetNormal);
    if (target === undefined) {
      throw new Error(
        `Geometry error: facelet ${facelet.index} maps to a non-sticker (${targetPosition.join(',')})`,
      );
    }
    sourceToTarget[facelet.index] = target;
    targetToSource[target] = facelet.index;
  }

  const cp = new Array<number>(8).fill(-1);
  const co = new Array<number>(8).fill(0);
  const ep = new Array<number>(12).fill(-1);
  const eo = new Array<number>(12).fill(0);

  for (let i = 0; i < 8; i++) {
    const targetFacelets = CORNER_FACELETS[i];
    const sourceFacelets = targetFacelets.map((t) => targetToSource[t]);
    const sourceSet = new Set(sourceFacelets);
    for (let j = 0; j < 8; j++) {
      const home = CORNER_FACELETS[j];
      if (home.every((f) => sourceSet.has(f))) {
        cp[i] = j;
        // Orientation = target slot (0, 1 or 2) that receives the cubie's
        // primary (U/D coloured) facelet.
        co[i] = sourceFacelets.findIndex((f) => f === home[0]);
        break;
      }
    }
    if (cp[i] < 0) throw new Error(`Geometry error: corner position ${i} has no source cubie`);
  }

  for (let i = 0; i < 12; i++) {
    const targetFacelets = EDGE_FACELETS[i];
    const sourceFacelets = targetFacelets.map((t) => targetToSource[t]);
    const sourceSet = new Set(sourceFacelets);
    for (let j = 0; j < 12; j++) {
      const home = EDGE_FACELETS[j];
      if (home.every((f) => sourceSet.has(f))) {
        ep[i] = j;
        eo[i] = sourceFacelets[0] === home[0] ? 0 : 1;
        break;
      }
    }
    if (ep[i] < 0) throw new Error(`Geometry error: edge position ${i} has no source cubie`);
  }

  return { cp, co, ep, eo };
}

/** Centre facelet geometry (used by the 3D viewer). */
export const CENTER_FACELETS = FACE_CENTER_INDICES;
