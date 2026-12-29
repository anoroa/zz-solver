/**
 * Core types for the ZZ Studio cube mathematics engine.
 *
 * Everything in `src/cube` is pure TypeScript and completely independent of
 * React, the DOM or any rendering layer so it can run inside Web Workers.
 */

/** The six faces, in the canonical facelet-block order U, R, F, D, L, B. */
export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'] as const;
export type Face = (typeof FACES)[number];

/**
 * A sticker colour is named after the face whose centre carries it in the
 * fixed colour scheme (U = white, R = red, F = green, D = yellow,
 * L = orange, B = blue).
 */
export type FaceletColor = Face;

/**
 * The 54 stickers in facelet order: U1..U9, R1..R9, F1..F9, D1..D9, L1..L9,
 * B1..B9 (row-major on each face, as seen from outside the cube).
 */
export type FaceletCube = FaceletColor[];

/** The 8 corner positions / pieces in Kociemba order. */
export const CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'] as const;
export type CornerName = (typeof CORNER_NAMES)[number];

/** The 12 edge positions / pieces in Kociemba order. */
export const EDGE_NAMES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'] as const;
export type EdgeName = (typeof EDGE_NAMES)[number];

/**
 * Full cubie-level cube state.
 *
 * - `cp[i]` is the corner piece (0..7) currently occupying corner position i.
 * - `co[i]` is that piece's twist (0..2) at position i.
 * - `ep[i]` is the edge piece (0..11) currently occupying edge position i.
 * - `eo[i]` is that piece's flip (0..1) at position i.
 */
export interface CubieCube {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];
}

/** All move symbols supported by the engine and notation parser. */
export const MOVE_SYMBOLS = ['U', 'R', 'F', 'D', 'L', 'B', 'M', 'E', 'S', 'x', 'y', 'z'] as const;
export type MoveSymbol = (typeof MOVE_SYMBOLS)[number];

/** Number of clockwise quarter turns: 1 = plain, 2 = half turn, 3 = prime. */
export type MoveAmount = 1 | 2 | 3;

/** A single move in Singmaster notation. */
export interface Move {
  readonly symbol: MoveSymbol;
  readonly amount: MoveAmount;
}

export type MoveCategory = 'face' | 'slice' | 'rotation';

export type CheckStatus = 'pass' | 'fail' | 'skipped';

export interface ValidationCheck {
  readonly id: string;
  readonly label: string;
  readonly status: CheckStatus;
  readonly message: string;
}

export interface ValidationIssue {
  readonly code: string;
  readonly check: string;
  readonly message: string;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly checks: ValidationCheck[];
  readonly errors: ValidationIssue[];
  /** Present only when the facelets describe a physically possible cube. */
  readonly cube: CubieCube | null;
}

/** A 3D position or normal vector on the integer cube lattice. */
export type Vec3 = readonly [number, number, number];
