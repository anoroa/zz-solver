import {
  CORNER_COLORS,
  CORNER_FACELETS,
  EDGE_COLORS,
  EDGE_FACELETS,
  SOLVED_FACELETS,
} from './constants';
import type { CubieCube, FaceletCube } from './types';

/** The solved cube in cubie form: identity permutations, zero orientations. */
export function createSolvedCube(): CubieCube {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

export function cloneCubieCube(cube: CubieCube): CubieCube {
  return {
    cp: cube.cp.slice(),
    co: cube.co.slice(),
    ep: cube.ep.slice(),
    eo: cube.eo.slice(),
  };
}

function arraysEqual(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** Exact cubie-state comparison. */
export function cubieCubeEquals(a: CubieCube, b: CubieCube): boolean {
  return (
    arraysEqual(a.cp, b.cp) &&
    arraysEqual(a.co, b.co) &&
    arraysEqual(a.ep, b.ep) &&
    arraysEqual(a.eo, b.eo)
  );
}

export function isSolvedCube(cube: CubieCube): boolean {
  return cubieCubeEquals(cube, SOLVED_CUBIE);
}

/**
 * Cubie -> facelet conversion.
 *
 * A corner `j` with orientation `ori` sitting at position `i` sends its
 * sticker `n` (0..2) to facelet slot `(n + ori) % 3` of that position.
 * An edge `j` with flip `flip` sitting at position `i` sends its sticker `n`
 * (0..1) to facelet slot `(n + flip) % 2`.
 */
export function toFacelets(cube: CubieCube): FaceletCube {
  // Centres never move in the cubie model: start from the solved layout so
  // the six centre facelets keep their fixed face colours, then overwrite
  // every corner and edge facelet below.
  const out: FaceletCube = [...SOLVED_FACELETS];

  for (let i = 0; i < 8; i++) {
    const piece = cube.cp[i];
    const ori = cube.co[i];
    const colors = CORNER_COLORS[piece];
    const slots = CORNER_FACELETS[i];
    for (let n = 0; n < 3; n++) {
      out[slots[(n + ori) % 3]] = colors[n];
    }
  }

  for (let i = 0; i < 12; i++) {
    const piece = cube.ep[i];
    const flip = cube.eo[i];
    const colors = EDGE_COLORS[piece];
    const slots = EDGE_FACELETS[i];
    for (let n = 0; n < 2; n++) {
      out[slots[(n + flip) % 2]] = colors[n];
    }
  }

  return out;
}

/**
 * Compose two cube transformations: the result is "apply `a`, then `b`".
 *
 * With a state S and a move M, the moved state is `composeCubes(S, M)`.
 */
export function composeCubes(a: CubieCube, b: CubieCube): CubieCube {
  const result: CubieCube = {
    cp: new Array<number>(8),
    co: new Array<number>(8),
    ep: new Array<number>(12),
    eo: new Array<number>(12),
  };

  for (let i = 0; i < 8; i++) {
    const source = b.cp[i];
    result.cp[i] = a.cp[source];
    result.co[i] = (a.co[source] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const source = b.ep[i];
    result.ep[i] = a.ep[source];
    result.eo[i] = (a.eo[source] + b.eo[i]) % 2;
  }

  return result;
}

/**
 * Group inverse: returns the unique cube `inv` such that
 * `composeCubes(cube, inv)` and `composeCubes(inv, cube)` are both solved.
 */
export function invertCube(cube: CubieCube): CubieCube {
  const result: CubieCube = {
    cp: new Array<number>(8),
    co: new Array<number>(8),
    ep: new Array<number>(12),
    eo: new Array<number>(12),
  };

  for (let position = 0; position < 8; position++) {
    const piece = cube.cp[position];
    result.cp[piece] = position;
    result.co[piece] = (3 - cube.co[position]) % 3;
  }
  for (let position = 0; position < 12; position++) {
    const piece = cube.ep[position];
    result.ep[piece] = position;
    result.eo[piece] = cube.eo[position] % 2;
  }

  return result;
}

/** Check that `perm` is a permutation of 0..perm.length-1. */
export function isPermutation(perm: readonly number[]): boolean {
  const seen = new Array<boolean>(perm.length).fill(false);
  for (const value of perm) {
    if (!Number.isInteger(value) || value < 0 || value >= perm.length || seen[value]) {
      return false;
    }
    seen[value] = true;
  }
  return true;
}

/**
 * Sign of a permutation: 0 for even, 1 for odd.
 * Counts transpositions via the cycle decomposition: parity = (n - cycles) mod 2.
 */
export function permutationParity(perm: readonly number[]): 0 | 1 {
  if (!isPermutation(perm)) {
    throw new RangeError('permutationParity expects a permutation of 0..n-1');
  }
  const visited = new Array<boolean>(perm.length).fill(false);
  let cycles = 0;
  for (let i = 0; i < perm.length; i++) {
    if (visited[i]) continue;
    cycles++;
    let j = i;
    while (!visited[j]) {
      visited[j] = true;
      j = perm[j];
    }
  }
  return ((perm.length - cycles) % 2) as 0 | 1;
}

export function cornerPermutationParity(cube: CubieCube): 0 | 1 {
  return permutationParity(cube.cp);
}

export function edgePermutationParity(cube: CubieCube): 0 | 1 {
  return permutationParity(cube.ep);
}

export function cornerOrientationSum(cube: CubieCube): number {
  return cube.co.reduce((sum, ori) => sum + ori, 0);
}

export function edgeOrientationSum(cube: CubieCube): number {
  return cube.eo.reduce((sum, flip) => sum + flip, 0);
}

/** The solved cube as a frozen constant (do not mutate). */
export const SOLVED_CUBIE: Readonly<CubieCube> = Object.freeze(createSolvedCube());

// Re-exported so callers can do `import { SOLVED_FACELETS } from './cubie'`.
export { SOLVED_FACELETS };
