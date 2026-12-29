import {
  CORNER_COLORS,
  CORNER_FACELETS,
  EDGE_COLORS,
  EDGE_FACELETS,
  SOLVED_FACELETS,
} from '../../src/cube/constants';
import { FACELET_GEOMETRY } from '../../src/cube/geometry';
import type {
  CubieCube,
  FaceletColor,
  Move,
  MoveAmount,
  MoveSymbol,
  Vec3,
} from '../../src/cube/types';

/**
 * Independent 3D facelet oracle used by the tests.
 *
 * It rotates stickers on the lattice using nothing but the facelet geometry
 * table and elementary rotation matrices. It deliberately does NOT call the
 * engine's cubie move tables, composition helpers or geometry-move builder.
 */
type Axis = 'x' | 'y' | 'z';

interface TurnInfo {
  axis: Axis;
  /** Layer coordinate along the axis, or null for a whole-cube rotation. */
  layer: -1 | 0 | 1 | null;
  /** 1 = clockwise seen from the positive end of the axis. */
  direction: 1 | -1;
}

export const ORACLE_TURNS: Record<MoveSymbol, TurnInfo> = {
  U: { axis: 'y', layer: 1, direction: 1 },
  D: { axis: 'y', layer: -1, direction: -1 },
  R: { axis: 'x', layer: 1, direction: 1 },
  L: { axis: 'x', layer: -1, direction: -1 },
  F: { axis: 'z', layer: 1, direction: 1 },
  B: { axis: 'z', layer: -1, direction: -1 },
  M: { axis: 'x', layer: 0, direction: -1 },
  E: { axis: 'y', layer: 0, direction: -1 },
  S: { axis: 'z', layer: 0, direction: 1 },
  x: { axis: 'x', layer: null, direction: 1 },
  y: { axis: 'y', layer: null, direction: 1 },
  z: { axis: 'z', layer: null, direction: 1 },
};

const AXIS_COMPONENT: Record<Axis, number> = { x: 0, y: 1, z: 2 };

function key(position: Vec3, normal: Vec3): string {
  return `${position.join(',')}|${normal.join(',')}`;
}

const GEOMETRY_KEY_TO_INDEX = new Map<string, number>(
  FACELET_GEOMETRY.map((facelet) => [key(facelet.position, facelet.normal), facelet.index]),
);

function rotate(vec: Vec3, axis: Axis, direction: 1 | -1): Vec3 {
  const [x, y, z] = vec;
  if (axis === 'x') return direction === 1 ? [x, z, -y] : [x, -z, y];
  if (axis === 'y') return direction === 1 ? [-z, y, x] : [z, y, -x];
  return direction === 1 ? [y, -x, z] : [-y, x, z];
}

/** Rotate stickers geometrically. Only valid for face moves when used as a cube state. */
export function oracleApplyMoveToFacelets(
  colors: readonly FaceletColor[],
  symbol: MoveSymbol,
  amount: MoveAmount,
): FaceletColor[] {
  const info = ORACLE_TURNS[symbol];
  const axisIndex = AXIS_COMPONENT[info.axis];
  const out = colors.slice();

  for (const facelet of FACELET_GEOMETRY) {
    if (info.layer !== null && facelet.position[axisIndex] !== info.layer) continue;

    let position = facelet.position;
    let normal = facelet.normal;
    for (let step = 0; step < amount; step++) {
      position = rotate(position, info.axis, info.direction);
      normal = rotate(normal, info.axis, info.direction);
    }
    const destination = GEOMETRY_KEY_TO_INDEX.get(key(position, normal));
    if (destination === undefined) {
      throw new Error(`Oracle: no sticker at ${key(position, normal)}`);
    }
    out[destination] = colors[facelet.index];
  }

  return out;
}

/**
 * Derive the cubie transformation of any move directly from the geometric
 * facelet oracle (centres are ignored, so this also works for slices and
 * whole-cube rotations).
 */
export function oracleCubieMove(symbol: MoveSymbol, amount: MoveAmount): CubieCube {
  const moved = oracleApplyMoveToFacelets(SOLVED_FACELETS, symbol, amount);
  const cube: CubieCube = {
    cp: new Array<number>(8).fill(-1),
    co: new Array<number>(8).fill(0),
    ep: new Array<number>(12).fill(-1),
    eo: new Array<number>(12).fill(0),
  };

  for (let i = 0; i < 8; i++) {
    const cols = CORNER_FACELETS[i].map((facelet) => moved[facelet]);
    let found = false;
    for (let j = 0; j < 8 && !found; j++) {
      for (let ori = 0; ori < 3; ori++) {
        if (
          cols[(0 + ori) % 3] === CORNER_COLORS[j][0] &&
          cols[(1 + ori) % 3] === CORNER_COLORS[j][1] &&
          cols[(2 + ori) % 3] === CORNER_COLORS[j][2]
        ) {
          cube.cp[i] = j;
          cube.co[i] = ori;
          found = true;
          break;
        }
      }
    }
    if (!found) throw new Error(`Oracle: corner position ${i} did not decode after ${symbol}`);
  }

  for (let i = 0; i < 12; i++) {
    const cols = EDGE_FACELETS[i].map((facelet) => moved[facelet]);
    let found = false;
    for (let j = 0; j < 12 && !found; j++) {
      const home = EDGE_COLORS[j];
      if (cols[0] === home[0] && cols[1] === home[1]) {
        cube.ep[i] = j;
        cube.eo[i] = 0;
        found = true;
      } else if (cols[0] === home[1] && cols[1] === home[0]) {
        cube.ep[i] = j;
        cube.eo[i] = 1;
        found = true;
      }
    }
    if (!found) throw new Error(`Oracle: edge position ${i} did not decode after ${symbol}`);
  }

  return cube;
}

/** Apply a move sequence to facelets using only the geometric oracle. */
export function oracleApplyMoves(
  colors: readonly FaceletColor[],
  moves: readonly Move[],
): FaceletColor[] {
  let state = colors.slice();
  for (const move of moves) {
    state = oracleApplyMoveToFacelets(state, move.symbol, move.amount);
  }
  return state;
}
