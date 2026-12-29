import { EDGE_NAMES, FACES, type EdgeName, type Face, type FaceletColor } from './types';

export const FACE_COUNT = 6;
export const STICKERS_PER_FACE = 9;
export const FACELET_COUNT = 54;

/** Facelet index = FACE_OFFSET[face] + row * 3 + col, with row/col in 0..2. */
export const FACE_OFFSET: Record<Face, number> = {
  U: 0,
  R: 9,
  F: 18,
  D: 27,
  L: 36,
  B: 45,
};

/** Index of the fixed centre sticker of each face. */
export const CENTER_INDEX: Record<Face, number> = {
  U: FACE_OFFSET.U + 4,
  R: FACE_OFFSET.R + 4,
  F: FACE_OFFSET.F + 4,
  D: FACE_OFFSET.D + 4,
  L: FACE_OFFSET.L + 4,
  B: FACE_OFFSET.B + 4,
};

/** All 54 facelet indices, grouped by face in U, R, F, D, L, B order. */
export const FACE_FACELETS: Record<Face, number[]> = {
  U: [0, 1, 2, 3, 4, 5, 6, 7, 8],
  R: [9, 10, 11, 12, 13, 14, 15, 16, 17],
  F: [18, 19, 20, 21, 22, 23, 24, 25, 26],
  D: [27, 28, 29, 30, 31, 32, 33, 34, 35],
  L: [36, 37, 38, 39, 40, 41, 42, 43, 44],
  B: [45, 46, 47, 48, 49, 50, 51, 52, 53],
};

export const FACE_CENTER_INDICES: readonly number[] = FACES.map((face) => CENTER_INDEX[face]);

export const SOLVED_FACELETS: readonly FaceletColor[] = FACES.flatMap((face) =>
  Array.from({ length: STICKERS_PER_FACE }, () => face),
);

export function isCenterFacelet(index: number): boolean {
  return FACE_CENTER_INDICES.includes(index);
}

export function faceOfFacelet(index: number): Face {
  return FACES[Math.floor(index / STICKERS_PER_FACE)];
}

/** 0-based row/column of a facelet on its face. */
export function faceletRowCol(index: number): { face: Face; row: number; col: number } {
  return {
    face: faceOfFacelet(index),
    row: Math.floor((index % STICKERS_PER_FACE) / 3),
    col: index % 3,
  };
}

/** Facelet index for a 0-based row/column on a face. */
export function faceletIndex(face: Face, row: number, col: number): number {
  return FACE_OFFSET[face] + row * 3 + col;
}

/** Human readable facelet name, e.g. 0 -> "U1", 13 -> "R5", 53 -> "B9". */
export function faceletName(index: number): string {
  const face = faceOfFacelet(index);
  return `${face}${(index - FACE_OFFSET[face]) + 1}`;
}

/**
 * Corner positions: the three facelets (as facelet indices) of each corner
 * position, in clockwise order with the U/D-coloured sticker first.
 * Order matches CORNER_NAMES: URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB.
 */
export const CORNER_FACELETS: readonly (readonly [number, number, number])[] = [
  [8, 9, 20], // URF: U9, R1, F3
  [6, 18, 38], // UFL: U7, F1, L3
  [0, 36, 47], // ULB: U1, L1, B3
  [2, 45, 11], // UBR: U3, B1, R3
  [29, 26, 15], // DFR: D3, F9, R7
  [27, 44, 24], // DLF: D1, L9, F7
  [33, 53, 42], // DBL: D7, B9, L7
  [35, 17, 51], // DRB: D9, R9, B7
];

/**
 * Edge positions: the two facelets of each edge position. The first facelet
 * holds the piece's primary colour (U/D for U/D-layer edges, F/B for middle
 * layer edges) when the edge is not flipped.
 * Order matches EDGE_NAMES: UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
 */
export const EDGE_FACELETS: readonly (readonly [number, number])[] = [
  [5, 10], // UR: U6, R2
  [7, 19], // UF: U8, F2
  [3, 37], // UL: U4, L2
  [1, 46], // UB: U2, B2
  [32, 16], // DR: D6, R8
  [28, 25], // DF: D2, F8
  [30, 43], // DL: D4, L8
  [34, 52], // DB: D8, B8
  [23, 12], // FR: F6, R4
  [21, 41], // FL: F4, L6
  [50, 39], // BL: B6, L4
  [48, 14], // BR: B4, R6
];

/**
 * Sticker colours of each corner piece in its home position.
 * Must stay aligned with CORNER_FACELETS and CORNER_NAMES.
 */
export const CORNER_COLORS: readonly (readonly [Face, Face, Face])[] = [
  ['U', 'R', 'F'], // URF
  ['U', 'F', 'L'], // UFL
  ['U', 'L', 'B'], // ULB
  ['U', 'B', 'R'], // UBR
  ['D', 'F', 'R'], // DFR
  ['D', 'L', 'F'], // DLF
  ['D', 'B', 'L'], // DBL
  ['D', 'R', 'B'], // DRB
];

/**
 * Sticker colours of each edge piece in its home position.
 * Must stay aligned with EDGE_FACELETS and EDGE_NAMES.
 */
export const EDGE_COLORS: readonly (readonly [Face, Face])[] = [
  ['U', 'R'], // UR
  ['U', 'F'], // UF
  ['U', 'L'], // UL
  ['U', 'B'], // UB
  ['D', 'R'], // DR
  ['D', 'F'], // DF
  ['D', 'L'], // DL
  ['D', 'B'], // DB
  ['F', 'R'], // FR
  ['F', 'L'], // FL
  ['B', 'L'], // BL
  ['B', 'R'], // BR
];

/** Lookup edge piece index (0..11) by its two home colours. */
export const EDGE_INDEX_BY_COLORS: ReadonlyMap<string, number> = new Map(
  EDGE_COLORS.map((colors, index) => [colors.join(''), index]),
);

/** Lookup corner piece index (0..7) by its three home colours. */
export const CORNER_INDEX_BY_COLORS: ReadonlyMap<string, number> = new Map(
  CORNER_COLORS.map((colors, index) => [colors.join(''), index]),
);

/** Facelet names for a corner position, e.g. ["U9", "R1", "F3"]. */
export function cornerFaceletNames(position: number): string[] {
  return CORNER_FACELETS[position].map(faceletName);
}

/** Facelet names for an edge position, e.g. ["U6", "R2"]. */
export function edgeFaceletNames(position: number): string[] {
  return EDGE_FACELETS[position].map(faceletName);
}

export function edgeName(position: number): EdgeName {
  return EDGE_NAMES[position];
}
