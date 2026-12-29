/**
 * ZZ Studio cube mathematics engine — public entry point.
 *
 * Convention summary (see README for the full documentation):
 * - Faces / colour blocks: U(0-8) R(9-17) F(18-26) D(27-35) L(36-44) B(45-53).
 * - Within a face, stickers are row-major as seen from outside the cube.
 * - Fixed colour scheme: U white, R red, F green, D yellow, L orange, B blue.
 * - Corners: URF UFL ULB UBR DFR DLF DBL DRB.
 * - Edges: UR UF UL UB DR DF DL DB FR FL BL BR.
 * - A move state maps each position to the piece that ends up there, so
 *   applying move M to state S is `composeCubes(S, M)`.
 */
export * from './types';
export * from './constants';
export * from './geometry';
export * from './cubie';
export * from './moves';
export * from './notation';
export * from './facelets';
export * from './scramble';
export * from './validation';
