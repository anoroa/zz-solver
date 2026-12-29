import { composeCubes, createSolvedCube, invertCube } from './cubie';
import { buildCubieMoveFromGeometry, type Axis } from './geometry';
import {
  FACES,
  MOVE_SYMBOLS,
  type CubieCube,
  type Face,
  type Move,
  type MoveAmount,
  type MoveCategory,
  type MoveSymbol,
} from './types';

/**
 * Base face-turn tables (clockwise quarter turns applied to a solved cube).
 *
 * They follow the standard Kociemba cubie numbering:
 *   corners: URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB
 *   edges:   UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR
 *
 * For every position i, `cp[i]` / `ep[i]` is the piece that ENDS UP at i and
 * `co[i]` / `eo[i]` is the orientation it has there. Equivalently the state
 * after a move M is `composeCubes(state, M)`.
 */
const FACE_BASE_CUBES: Record<Face, CubieCube> = {
  U: {
    cp: [3, 0, 1, 2, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  R: {
    cp: [4, 1, 2, 0, 7, 5, 6, 3],
    co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  F: {
    cp: [1, 5, 2, 3, 0, 4, 6, 7],
    co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
    eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  },
  D: {
    cp: [0, 1, 2, 3, 5, 6, 7, 4],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  L: {
    cp: [0, 2, 6, 3, 4, 1, 5, 7],
    co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  B: {
    cp: [0, 1, 3, 7, 4, 5, 2, 6],
    co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
    eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
  },
};

/**
 * Whole-cube rotations x, y, z (clockwise in the direction of R, U, F) are
 * derived from the 3D facelet geometry so they always agree with the
 * facelet model used by tests and the 3D viewer.
 *
 * Internally a rotation is an ordinary cubie permutation applied to all 20
 * pieces: it relabels the frame and is NOT a scramble move. Because a
 * rotation in notation physically carries the centres with it, a solution
 * that contains rotations only verifies as solved if the rotations cancel
 * out (net frame orientation identity).
 */
const ROTATION_BASE_CUBES: Record<Axis, CubieCube> = {
  x: buildCubieMoveFromGeometry('x', 1, null),
  y: buildCubieMoveFromGeometry('y', 1, null),
  z: buildCubieMoveFromGeometry('z', 1, null),
};

/** Apply a sequence of cube transformations left to right. */
function sequence(...cubes: CubieCube[]): CubieCube {
  return cubes.reduce<CubieCube>((state, cube) => composeCubes(state, cube), createSolvedCube());
}

/**
 * Slice moves. Slices are NOT stored as hand-written tables: each one is
 * defined as a composition of face turns and a whole-cube rotation, which
 * is exactly how slice moves relate to fixed-centre cubie coordinates.
 *
 * With rotations following R/U/F:
 *   x = R M' L'   =>   M = L' x' R      (M turns like L)
 *   y = U E' D'   =>   E = D' y' U      (E turns like D)
 *   z = F S  B'   =>   S = F' z  B      (S turns like F)
 *
 * Corner pieces are untouched by these compositions; only the four edges
 * of the slice and (conceptually) the four centres move.
 */
const SLICE_BASE_CUBES: Record<'M' | 'E' | 'S', CubieCube> = {
  M: sequence(invertCube(FACE_BASE_CUBES.L), invertCube(ROTATION_BASE_CUBES.x), FACE_BASE_CUBES.R),
  E: sequence(invertCube(FACE_BASE_CUBES.D), invertCube(ROTATION_BASE_CUBES.y), FACE_BASE_CUBES.U),
  S: sequence(invertCube(FACE_BASE_CUBES.F), ROTATION_BASE_CUBES.z, FACE_BASE_CUBES.B),
};

const BASE_CUBES: Record<MoveSymbol, CubieCube> = {
  U: FACE_BASE_CUBES.U,
  R: FACE_BASE_CUBES.R,
  F: FACE_BASE_CUBES.F,
  D: FACE_BASE_CUBES.D,
  L: FACE_BASE_CUBES.L,
  B: FACE_BASE_CUBES.B,
  M: SLICE_BASE_CUBES.M,
  E: SLICE_BASE_CUBES.E,
  S: SLICE_BASE_CUBES.S,
  x: ROTATION_BASE_CUBES.x,
  y: ROTATION_BASE_CUBES.y,
  z: ROTATION_BASE_CUBES.z,
};

/** Quarter / half / three-quarter turn tables for one move symbol. */
function buildPowers(base: CubieCube): readonly [CubieCube, CubieCube, CubieCube] {
  const twice = composeCubes(base, base);
  const thrice = composeCubes(twice, base);
  return [base, twice, thrice];
}

const MOVE_POWERS: Record<MoveSymbol, readonly [CubieCube, CubieCube, CubieCube]> = Object.fromEntries(
  MOVE_SYMBOLS.map((symbol) => [symbol, buildPowers(BASE_CUBES[symbol])]),
) as Record<MoveSymbol, readonly [CubieCube, CubieCube, CubieCube]>;

const CATEGORY_BY_SYMBOL: Record<MoveSymbol, MoveCategory> = {
  U: 'face',
  R: 'face',
  F: 'face',
  D: 'face',
  L: 'face',
  B: 'face',
  M: 'slice',
  E: 'slice',
  S: 'slice',
  x: 'rotation',
  y: 'rotation',
  z: 'rotation',
};

/** Category of a move symbol: ordinary face turn, slice move or rotation. */
export function moveCategory(symbol: MoveSymbol): MoveCategory {
  return CATEGORY_BY_SYMBOL[symbol];
}

export function isFaceMoveSymbol(symbol: MoveSymbol): symbol is Face {
  return CATEGORY_BY_SYMBOL[symbol] === 'face';
}

export function isSliceMoveSymbol(symbol: MoveSymbol): symbol is 'M' | 'E' | 'S' {
  return CATEGORY_BY_SYMBOL[symbol] === 'slice';
}

export function isRotationSymbol(symbol: MoveSymbol): symbol is Axis {
  return CATEGORY_BY_SYMBOL[symbol] === 'rotation';
}

/**
 * The base (clockwise quarter-turn) cube table for a symbol. Primarily
 * exported for tests and for solver heuristics; treat the result as
 * read-only.
 */
export function getBaseCube(symbol: MoveSymbol): CubieCube {
  return BASE_CUBES[symbol];
}

/**
 * Cubie transformation for a move. The returned object is a shared,
 * read-only table entry: never mutate it.
 */
export function getMoveCube(move: Move): CubieCube {
  return MOVE_POWERS[move.symbol][move.amount - 1];
}

/** Apply a single move to a cube state, returning a new state. */
export function applyMove(cube: CubieCube, move: Move): CubieCube {
  return composeCubes(cube, getMoveCube(move));
}

/** Apply a list of moves in order, returning a new state. */
export function applyMoves(cube: CubieCube, moves: readonly Move[]): CubieCube {
  let state = cube;
  for (const move of moves) {
    state = composeCubes(state, getMoveCube(move));
  }
  return state;
}

/** Inverse of a single move: X' <-> X, X2 <-> X2. */
export function invertMove(move: Move): Move {
  const inverted: Record<MoveAmount, MoveAmount> = { 1: 3, 2: 2, 3: 1 };
  return { symbol: move.symbol, amount: inverted[move.amount] };
}

/** True when two moves are the same symbol with the same turn amount. */
export function movesEqual(a: Move, b: Move): boolean {
  return a.symbol === b.symbol && a.amount === b.amount;
}

/** Inverse of a move list: reverse the order and invert every move. */
export function invertMoves(moves: readonly Move[]): Move[] {
  return moves
    .slice()
    .reverse()
    .map(invertMove);
}

/** All 18 face-turn moves (U, R, F, D, L, B with '', '2, '). */
export function allFaceMoves(): Move[] {
  return FACES.flatMap((symbol) =>
    ([1, 2, 3] as const).map((amount) => ({ symbol, amount }) as Move),
  );
}
