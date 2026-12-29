import { createSolvedCube, toFacelets } from './cubie';
import { applyMoves } from './moves';
import { formatAlgorithm, parseAlgorithm } from './notation';
import type { Face, FaceletCube, Move, MoveAmount } from './types';

/** A random number generator returning values in [0, 1). */
export type RandomSource = () => number;

const AXIS_FACE_PAIRS: readonly (readonly [Face, Face])[] = [
  ['U', 'D'],
  ['R', 'L'],
  ['F', 'B'],
];

/**
 * Generate a random-move scramble.
 *
 * Consecutive moves never share an axis (so opposite faces never follow each
 * other and the same face never repeats), and every move is a quarter, half
 * or three-quarter turn. With the standard 20 moves this is the classic
 * 3x3 random-move scramble model.
 */
export function generateScramble(length = 20, random: RandomSource = Math.random): Move[] {
  if (!Number.isInteger(length) || length < 0) {
    throw new RangeError('Scramble length must be a non-negative integer.');
  }

  const next = (): number => {
    const value = random();
    return Math.min(Math.max(value, 0), 0.999999999);
  };

  const moves: Move[] = [];
  let lastAxis = -1;

  for (let i = 0; i < length; i++) {
    let axis = Math.floor(next() * 3);
    if (axis === lastAxis) {
      axis = (axis + 1 + Math.floor(next() * 2)) % 3;
    }
    lastAxis = axis;

    const pair = AXIS_FACE_PAIRS[axis];
    const face = pair[next() < 0.5 ? 0 : 1];
    const amount = (1 + Math.floor(next() * 3)) as MoveAmount;
    moves.push({ symbol: face, amount });
  }

  return moves;
}

/** Random-move scramble formatted as Singmaster text. */
export function generateScrambleString(length = 20, random: RandomSource = Math.random): string {
  return formatAlgorithm(generateScramble(length, random));
}

/**
 * Apply a scramble (move list or notation text) to a solved cube and return
 * its facelets.
 *
 * Face-turn-only sequences (including every sequence produced by
 * `generateScramble`) always decode to a legal fixed-centre state. Slice and
 * whole-cube-rotation moves are cubie-frame permutations that pin the centres,
 * so an odd number of slice/rotation quarter turns yields a facelet pattern
 * that fails parity validation; callers should run `validateFacelets` when the
 * input may contain M/E/S/x/y/z moves.
 */
export function applyScrambleToFacelets(scramble: string | readonly Move[]): FaceletCube {
  const moves = typeof scramble === 'string' ? parseAlgorithm(scramble) : scramble;
  return toFacelets(applyMoves(createSolvedCube(), moves));
}
