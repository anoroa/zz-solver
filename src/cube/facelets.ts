import { FACELET_COUNT, SOLVED_FACELETS, STICKERS_PER_FACE } from './constants';
import { FACES, type Face, type FaceletColor, type FaceletCube } from './types';

/** A fresh solved cube in facelet form: UUUUUUUUU RRRRRRRRR ... BBBBBBBBB. */
export function createSolvedFacelets(): FaceletCube {
  return [...SOLVED_FACELETS];
}

export function cloneFacelets(colors: readonly FaceletColor[]): FaceletCube {
  return colors.slice();
}

/** Compact 54-character representation (U1..U9, R1..R9, ..., B9). */
export function faceletsToString(colors: readonly FaceletColor[]): string {
  return colors.join('');
}

/** Parse a 54-character facelet string. Throws on wrong length or colours. */
export function faceletsFromString(text: string): FaceletCube {
  const trimmed = text.trim().toUpperCase();
  if (trimmed.length !== FACELET_COUNT) {
    throw new Error(`Expected ${FACELET_COUNT} facelets, received ${trimmed.length}.`);
  }
  const colors: FaceletColor[] = [];
  for (const char of trimmed) {
    if (!(FACES as readonly string[]).includes(char)) {
      throw new Error(`Invalid facelet colour "${char}". Use only U, R, F, D, L, B.`);
    }
    colors.push(char as Face);
  }
  return colors;
}

export function faceletsEqual(a: readonly FaceletColor[], b: readonly FaceletColor[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function isSolvedFacelets(colors: readonly FaceletColor[]): boolean {
  return faceletsEqual(colors, SOLVED_FACELETS);
}

export function countFaceletColors(colors: readonly FaceletColor[]): Record<Face, number> {
  const counts: Record<Face, number> = { U: 0, R: 0, F: 0, D: 0, L: 0, B: 0 };
  for (const color of colors) {
    if (color in counts) counts[color]++;
  }
  return counts;
}

/** True when exactly nine stickers of every colour are present. */
export function hasNineOfEachColor(colors: readonly FaceletColor[]): boolean {
  const counts = countFaceletColors(colors);
  return FACES.every((face) => counts[face] === STICKERS_PER_FACE);
}
