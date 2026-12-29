import { describe, expect, it } from 'vitest';
import {
  EDGE_FACELETS,
  CORNER_FACELETS,
  FACE_CENTER_INDICES,
  applyMove,
  applyMoves,
  cornerOrientationSum,
  cornerPermutationParity,
  countFaceletColors,
  createSolvedCube,
  createSolvedFacelets,
  edgeOrientationSum,
  edgePermutationParity,
  faceletsEqual,
  faceletsFromString,
  faceletsToString,
  faceletName,
  hasNineOfEachColor,
  isSolvedFacelets,
  parseAlgorithm,
  parseMove,
  permutationParity,
  toFacelets,
  validateFacelets,
  type CubieCube,
  type FaceletColor,
  type Move,
  type MoveAmount,
  type MoveSymbol,
} from '../../src/cube';
import { createSeededRandom } from '../../src/utils/random';
import { oracleApplyMoves } from './helpers';

const SOLVED_STRING = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

function randomScrambles(count: number, seed = 4242): Move[][] {
  const random = createSeededRandom(seed);
  const faces: readonly MoveSymbol[] = ['U', 'R', 'F', 'D', 'L', 'B'];
  const result: Move[][] = [];
  for (let s = 0; s < count; s++) {
    const scramble: Move[] = [];
    let lastAxis = -1;
    for (let i = 0; i < 18; i++) {
      let axis = Math.floor(random() * 3);
      if (axis === lastAxis) axis = (axis + 1) % 3;
      lastAxis = axis;
      const face = faces[axis * 2 + (random() < 0.5 ? 0 : 1)];
      const amount = (1 + Math.floor(random() * 3)) as MoveAmount;
      scramble.push({ symbol: face, amount });
    }
    result.push(scramble);
  }
  return result;
}

describe('facelet utilities', () => {
  it('creates a fresh solved facelet cube each time', () => {
    const a = createSolvedFacelets();
    expect(a).toHaveLength(54);
    expect(faceletsToString(a)).toBe(SOLVED_STRING);
    expect(isSolvedFacelets(a)).toBe(true);
    a[0] = 'R';
    expect(isSolvedFacelets(a)).toBe(false);
    expect(createSolvedFacelets()[0]).toBe('U');
  });

  it('round-trips facelet strings and rejects malformed strings', () => {
    expect(faceletsToString(faceletsFromString(SOLVED_STRING))).toBe(SOLVED_STRING);
    expect(() => faceletsFromString('U'.repeat(53))).toThrow(/Expected 54 facelets/);
    expect(() => faceletsFromString('X' + SOLVED_STRING.slice(1))).toThrow(/Invalid facelet colour "X"/);
    expect(() => faceletsFromString('X'.repeat(54))).toThrow(/Invalid facelet colour "X"/);
  });

  it('counts colours and checks nine of each', () => {
    const solved = createSolvedFacelets();
    expect(countFaceletColors(solved)).toEqual({ U: 9, R: 9, F: 9, D: 9, L: 9, B: 9 });
    expect(hasNineOfEachColor(solved)).toBe(true);
    const edited = solved.slice();
    edited[0] = 'R';
    expect(countFaceletColors(edited)).toEqual({ U: 8, R: 10, F: 9, D: 9, L: 9, B: 9 });
    expect(hasNineOfEachColor(edited)).toBe(false);
  });

  it('names facelets in U1..B9 notation', () => {
    expect(faceletName(0)).toBe('U1');
    expect(faceletName(8)).toBe('U9');
    expect(faceletName(9)).toBe('R1');
    expect(faceletName(13)).toBe('R5');
    expect(faceletName(22)).toBe('F5');
    expect(faceletName(31)).toBe('D5');
    expect(faceletName(40)).toBe('L5');
    expect(faceletName(49)).toBe('B5');
    expect(faceletName(53)).toBe('B9');
  });

  it('has centres at the middle facelet of every face block', () => {
    expect(FACE_CENTER_INDICES).toEqual([4, 13, 22, 31, 40, 49]);
  });
});

describe('facelet <-> cubie conversion', () => {
  it('solved cube converts to the solved facelet layout', () => {
    expect(faceletsToString(toFacelets(createSolvedCube()))).toBe(SOLVED_STRING);
    const validation = validateFacelets(createSolvedFacelets());
    expect(validation.valid).toBe(true);
    expect(validation.cube).toEqual(createSolvedCube());
  });

  it('matches the hand-derived facelet state after U', () => {
    const state = applyMove(createSolvedCube(), parseMove('U'));
    const expected =
      'UUUUUUUUU' + 'BBBRRRRRR' + 'RRRFFFFFF' + 'DDDDDDDDD' + 'FFFLLLLLL' + 'LLLBBBBBB';
    expect(faceletsToString(toFacelets(state))).toBe(expected);
    const validation = validateFacelets(faceletsFromString(expected));
    expect(validation.valid).toBe(true);
    expect(validation.cube).toEqual(state);
  });

  it('round-trips random legal states: cube -> facelets -> cube', () => {
    for (const scramble of randomScrambles(30)) {
      const cube = applyMoves(createSolvedCube(), scramble);
      const facelets = toFacelets(cube);
      const validation = validateFacelets(facelets);
      expect(validation.valid).toBe(true);
      expect(validation.cube).toEqual(cube);
      expect(toFacelets(validation.cube!)).toEqual(facelets);
      expect(hasNineOfEachColor(facelets)).toBe(true);
    }
  });

  it('agrees with the geometric oracle for face moves on random states', () => {
    const faceMoves: Move[] = [...'RUFLDB'].map((face) => parseMove(face));
    for (const scramble of randomScrambles(5, 777)) {
      const cube = applyMoves(createSolvedCube(), scramble);
      expect(toFacelets(cube)).toEqual(oracleApplyMoves(createSolvedFacelets(), scramble));
      for (const move of faceMoves) {
        expect(toFacelets(applyMoves(cube, [move]))).toEqual(
          oracleApplyMoves(oracleApplyMoves(createSolvedFacelets(), scramble), [move]),
        );
      }
    }
  });

  it('each corner/edge position covers three/two distinct facelets', () => {
    expect(new Set(CORNER_FACELETS.flat()).size).toBe(24);
    expect(new Set(EDGE_FACELETS.flat()).size).toBe(24);
    expect(new Set([...CORNER_FACELETS.flat(), ...EDGE_FACELETS.flat()]).size).toBe(48);
    // The remaining six facelets are the centres.
    const nonCentres = new Set([...CORNER_FACELETS.flat(), ...EDGE_FACELETS.flat()]);
    const centres = Array.from({ length: 54 }, (_, i) => i).filter((i) => !nonCentres.has(i));
    expect(centres).toEqual([...FACE_CENTER_INDICES]);
  });

  it('legacy string helpers compare facelet arrays', () => {
    const a = createSolvedFacelets();
    expect(faceletsEqual(a, a.slice())).toBe(true);
    expect(faceletsEqual(a, [...a.slice(0, 53), 'R'])).toBe(false);
    expect(faceletsEqual(a, a.slice(0, 53))).toBe(false);
  });
});

describe('corner orientation, edge orientation and permutation parity helpers', () => {
  const solved = createSolvedCube();

  it('solved cube has zero twist, zero flip and even permutations', () => {
    expect(cornerOrientationSum(solved)).toBe(0);
    expect(edgeOrientationSum(solved)).toBe(0);
    expect(cornerPermutationParity(solved)).toBe(0);
    expect(edgePermutationParity(solved)).toBe(0);
    expect(permutationParity([0])).toBe(0);
  });

  it('a single corner twist changes the corner sum, a single edge flip changes the edge sum', () => {
    const twisted: CubieCube = { ...createSolvedCube(), co: [1, 0, 0, 0, 0, 0, 0, 0] };
    expect(cornerOrientationSum(twisted)).toBe(1);
    const flipped: CubieCube = { ...createSolvedCube(), eo: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
    expect(edgeOrientationSum(flipped)).toBe(1);
  });

  it('detects the parity of permutations', () => {
    expect(permutationParity([1, 0, 2, 3, 4, 5, 6, 7])).toBe(1); // one transposition
    expect(permutationParity([1, 2, 0, 3, 4, 5, 6, 7])).toBe(0); // one 3-cycle
    expect(permutationParity([1, 0, 3, 2, 4, 5, 6, 7])).toBe(0); // two transpositions
    expect(permutationParity([7, 6, 5, 4, 3, 2, 1, 0])).toBe(0); // four transpositions
    expect(() => permutationParity([0, 0, 1])).toThrow(RangeError);
    expect(() => permutationParity([0, 1, 3])).toThrow(RangeError);
  });

  it('every legal scramble preserves the invariant sums and matching parity', () => {
    for (const scramble of randomScrambles(40, 99)) {
      const cube = applyMoves(solved, scramble);
      expect(cornerOrientationSum(cube) % 3).toBe(0);
      expect(edgeOrientationSum(cube) % 2).toBe(0);
      expect(cornerPermutationParity(cube)).toBe(edgePermutationParity(cube));
    }
  });

  it('a single quarter turn is an odd permutation on corners and on edges; half turns are even', () => {
    for (const face of ['U', 'R', 'F', 'D', 'L', 'B'] as const) {
      const quarter = applyMove(solved, { symbol: face, amount: 1 });
      const half = applyMove(solved, { symbol: face, amount: 2 });
      expect(cornerPermutationParity(quarter), `${face} corners`).toBe(1);
      expect(edgePermutationParity(quarter), `${face} edges`).toBe(1);
      expect(cornerPermutationParity(half), `${face}2 corners`).toBe(0);
      expect(edgePermutationParity(half), `${face}2 edges`).toBe(0);
    }
  });

  it('known algorithms have the expected parity', () => {
    const alg = (text: string): CubieCube => applyMoves(solved, parseAlgorithm(text));
    // Sune: R U R' U R U2 R' is an even corner 3-cycle (plus corner twists).
    const sune = alg("R U R' U R U2 R'");
    expect(cornerPermutationParity(sune)).toBe(0);
    expect(edgePermutationParity(sune)).toBe(0);
    // U-perm (R U' R U R U R U' R' U' R2): 3-cycle of edges, even.
    const uPerm = alg("R U' R U R U R U' R' U' R2");
    expect(cornerPermutationParity(uPerm)).toBe(0);
    expect(edgePermutationParity(uPerm)).toBe(0);
    // A single face move is odd on both.
    expect(cornerPermutationParity(alg('R'))).toBe(1);
  });
});

describe('different scramble lengths and kinds', () => {
  it('handles an empty scramble as the solved cube', () => {
    const empty: FaceletColor[] = createSolvedFacelets();
    expect(validateFacelets(empty).cube).toEqual(createSolvedCube());
  });

  it('a scramble applied twice is not solved, but scramble + inverse is', () => {
    const scramble = "R U2 F' L D B2 R' U F2";
    const applied = applyMoves(createSolvedCube(), parseAlgorithm(scramble));
    expect(applied).not.toEqual(createSolvedCube());
    const inverse = parseAlgorithm("F2 U' R B2 D' L' F U2 R'");
    expect(applyMoves(applied, inverse)).toEqual(createSolvedCube());
  });
});
