import { describe, expect, it } from 'vitest';
import {
  applyMoves,
  checkCubieLegality,
  cloneCubieCube,
  countFaceletColors,
  createSolvedCube,
  createSolvedFacelets,
  parseAlgorithm,
  toFacelets,
  validateFacelets,
  type CubieCube,
  type FaceletColor,
  type FaceletCube,
  type Move,
  type ValidationResult,
} from '../../src/cube';

function apply(moves: readonly Move[]): CubieCube {
  return applyMoves(createSolvedCube(), moves);
}

function scramble(text: string): CubieCube {
  return applyMoves(createSolvedCube(), parseAlgorithm(text));
}

const CHECK_IDS = [
  'centers',
  'counts',
  'corners',
  'edges',
  'cornerOrientation',
  'edgeOrientation',
  'parity',
];

function errorCodes(result: ValidationResult): string[] {
  return result.errors.map((error) => error.code);
}

function statusOf(result: ValidationResult, id: string): string | undefined {
  return result.checks.find((check) => check.id === id)?.status;
}

function roundTrip(cube: CubieCube): FaceletCube {
  return toFacelets(cube);
}

function editedSolved(edits: Record<number, FaceletColor>): FaceletCube {
  const colors = createSolvedFacelets();
  for (const [index, color] of Object.entries(edits)) colors[Number(index)] = color;
  return colors;
}

describe('validateFacelets — legal states', () => {
  it('accepts the solved cube and reports all seven checks as passing', () => {
    const result = validateFacelets(createSolvedFacelets());
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.cube).toEqual(createSolvedCube());
    expect(result.checks.map((check) => check.id)).toEqual(CHECK_IDS);
    expect(result.checks.every((check) => check.status === 'pass')).toBe(true);
  });

  it('every single face move and its double/inverse is legal', () => {
    for (const face of ['U', 'R', 'F', 'D', 'L', 'B'] as const) {
      for (const amount of [1, 2, 3] as const) {
        const state = apply([{ symbol: face, amount }]);
        const result = validateFacelets(toFacelets(state));
        expect(result.valid, `${face}${amount}`).toBe(true);
        expect(result.cube).toEqual(state);
      }
    }
  });

  it('known legal scrambles decode back to the exact cubie state', () => {
    const scrambles = [
      "R U R' U'",
      "F R U R' U' F'",
      "R U2 F' L D B2 R' U F2 L' B",
      "D2 L2 B' R F2 U' L2 D F' U2 R2 B2 D2",
      'M2 U M2 U2 M2 U M2',
    ];
    for (const text of scrambles) {
      const state = scramble(text);
      const facelets = toFacelets(state);
      expect(countFaceletColors(facelets), text).toEqual({
        U: 9,
        R: 9,
        F: 9,
        D: 9,
        L: 9,
        B: 9,
      });
      const result = validateFacelets(facelets);
      expect(result.valid, text).toBe(true);
      expect(result.cube, text).toEqual(state);
    }
  });

  it('accepts a state with one corner and one edge swapped (both permutations odd)', () => {
    const cube = createSolvedCube();
    [cube.cp[0], cube.cp[1]] = [cube.cp[1], cube.cp[0]];
    [cube.ep[0], cube.ep[1]] = [cube.ep[1], cube.ep[0]];
    const result = validateFacelets(roundTrip(cube));
    expect(result.valid).toBe(true);
    expect(result.cube).toEqual(cube);
  });

  it('accepts a pure corner 3-cycle (even corner and edge permutations)', () => {
    const cube = createSolvedCube();
    cube.cp = [1, 2, 0, 3, 4, 5, 6, 7];
    const result = validateFacelets(roundTrip(cube));
    expect(result.valid).toBe(true);
    expect(result.cube).toEqual(cube);
  });
});

describe('validateFacelets — colour counts and centres', () => {
  it('rejects a cube with wrong colour counts', () => {
    const colors = editedSolved({ 0: 'R' }); // U1 white -> red
    const result = validateFacelets(colors);
    expect(result.valid).toBe(false);
    expect(result.cube).toBeNull();
    expect(statusOf(result, 'counts')).toBe('fail');
    expect(errorCodes(result)).toContain('COLOR_COUNTS');
    const countsCheck = result.checks.find((check) => check.id === 'counts');
    expect(countsCheck?.message).toContain('U ×8');
    expect(countsCheck?.message).toContain('R ×10');
    // U1 sits in corner ULB, which now reads R, L, B: not a corner piece.
    expect(errorCodes(result)).toContain('CORNER_IMPOSSIBLE');
    expect(result.errors.some((error) => error.message.includes('Corner position ULB'))).toBe(true);
  });

  it('rejects swapped centres and skips piece-level checks', () => {
    const colors = createSolvedFacelets();
    [colors[4], colors[13]] = [colors[13], colors[4]]; // swap U and R centres
    const result = validateFacelets(colors);
    expect(result.valid).toBe(false);
    expect(result.cube).toBeNull();
    expect(errorCodes(result)).toEqual(['CENTERS']);
    expect(statusOf(result, 'centers')).toBe('fail');
    expect(statusOf(result, 'counts')).toBe('pass'); // counts are still 9 each
    for (const id of ['corners', 'edges', 'cornerOrientation', 'edgeOrientation', 'parity']) {
      expect(statusOf(result, id), id).toBe('skipped');
    }
    const centersCheck = result.checks.find((check) => check.id === 'centers');
    expect(centersCheck?.message).toContain('R, U, F, D, L, B');
  });

  it('reports both centre and count failures when both are wrong', () => {
    const colors = editedSolved({ 4: 'R' }); // U centre becomes red
    const result = validateFacelets(colors);
    expect(result.valid).toBe(false);
    expect(errorCodes(result)).toEqual(['CENTERS', 'COLOR_COUNTS']);
    expect(statusOf(result, 'counts')).toBe('fail');
    expect(statusOf(result, 'corners')).toBe('skipped');
  });

  it('rejects structurally malformed sticker arrays', () => {
    for (const bad of [
      [] as unknown as FaceletCube,
      'U'.repeat(53).split('') as FaceletColor[],
      ['X', ...createSolvedFacelets().slice(1)] as unknown as FaceletCube,
    ]) {
      const result = validateFacelets(bad);
      expect(result.valid).toBe(false);
      expect(result.cube).toBeNull();
      expect(errorCodes(result)).toEqual(['STRUCTURE']);
      expect(result.checks).toHaveLength(1);
      expect(result.checks[0].status).toBe('fail');
    }
  });
});

describe('validateFacelets — piece-level legality', () => {
  it('rejects a single twisted corner at every position and in both directions', () => {
    for (let position = 0; position < 8; position++) {
      for (const twist of [1, 2]) {
        const cube = createSolvedCube();
        cube.co[position] = twist;
        const result = validateFacelets(toFacelets(cube));
        expect(result.valid, `corner ${position} twist ${twist}`).toBe(false);
        expect(result.cube).toBeNull();
        expect(errorCodes(result), `corner ${position} twist ${twist}`).toEqual(['CORNER_TWIST']);
        expect(statusOf(result, 'corners')).toBe('pass');
        expect(statusOf(result, 'edges')).toBe('pass');
        expect(statusOf(result, 'cornerOrientation')).toBe('fail');
        expect(statusOf(result, 'parity')).toBe('pass');
        const message = result.errors[0].message;
        expect(message).toContain('Corner twist sum is');
        expect(message).toContain('must be ≡ 0 mod 3');
      }
    }
  });

  it('rejects a single flipped edge at every position', () => {
    for (let position = 0; position < 12; position++) {
      const cube = createSolvedCube();
      cube.eo[position] = 1;
      const result = validateFacelets(toFacelets(cube));
      expect(result.valid, `edge ${position}`).toBe(false);
      expect(errorCodes(result), `edge ${position}`).toEqual(['EDGE_FLIP']);
      expect(statusOf(result, 'cornerOrientation')).toBe('pass');
      expect(statusOf(result, 'edgeOrientation')).toBe('fail');
      expect(result.errors[0].message).toContain('must be even');
    }
  });

  it('accepts two twisted corners whose twists sum to three', () => {
    const cube = createSolvedCube();
    cube.co[0] = 1;
    cube.co[1] = 2;
    const result = validateFacelets(toFacelets(cube));
    expect(result.valid).toBe(true);
    expect(result.cube).toEqual(cube);
  });

  it('accepts two flipped edges', () => {
    const cube = createSolvedCube();
    cube.eo[3] = 1;
    cube.eo[9] = 1;
    const result = validateFacelets(toFacelets(cube));
    expect(result.valid).toBe(true);
    expect(result.cube).toEqual(cube);
  });

  it('rejects a lone corner swap and a lone edge swap on parity grounds', () => {
    const cornerSwap = createSolvedCube();
    [cornerSwap.cp[0], cornerSwap.cp[1]] = [cornerSwap.cp[1], cornerSwap.cp[0]];
    const cornerResult = validateFacelets(toFacelets(cornerSwap));
    expect(cornerResult.valid).toBe(false);
    expect(errorCodes(cornerResult)).toEqual(['PARITY']);
    expect(statusOf(cornerResult, 'corners')).toBe('pass');
    expect(statusOf(cornerResult, 'edges')).toBe('pass');
    expect(statusOf(cornerResult, 'parity')).toBe('fail');
    expect(cornerResult.errors[0].message).toContain('odd');
    expect(cornerResult.errors[0].message).toContain('even');

    const edgeSwap = createSolvedCube();
    [edgeSwap.ep[4], edgeSwap.ep[7]] = [edgeSwap.ep[7], edgeSwap.ep[4]];
    const edgeResult = validateFacelets(toFacelets(edgeSwap));
    expect(edgeResult.valid).toBe(false);
    expect(errorCodes(edgeResult)).toEqual(['PARITY']);
  });

  it('accepts two corner swaps (even permutation) as legal', () => {
    const cube = createSolvedCube();
    [cube.cp[0], cube.cp[1]] = [cube.cp[1], cube.cp[0]];
    [cube.cp[2], cube.cp[3]] = [cube.cp[3], cube.cp[2]];
    const result = validateFacelets(toFacelets(cube));
    // Two corner swaps = even permutation; edge permutation is identity (even).
    expect(result.valid).toBe(true);
    expect(result.cube).toEqual(cube);
  });

  it('rejects duplicate and missing corners', () => {
    const cube = createSolvedCube();
    cube.cp[1] = 0; // UFL position now also holds the URF piece -> UFL piece missing
    const result = validateFacelets(toFacelets(cube));
    expect(result.valid).toBe(false);
    expect(errorCodes(result)).toContain('CORNER_DUPLICATE');
    expect(errorCodes(result)).toContain('CORNER_MISSING');
    expect(statusOf(result, 'corners')).toBe('fail');
    expect(result.errors.some((e) => e.message.includes('Corner piece URF appears 2 times'))).toBe(true);
    expect(result.errors.some((e) => e.message.includes('Corner piece UFL is missing'))).toBe(true);
  });

  it('rejects duplicate and missing edges', () => {
    const cube = createSolvedCube();
    cube.ep[1] = 0; // UF position now holds a second UR piece
    const result = validateFacelets(toFacelets(cube));
    expect(result.valid).toBe(false);
    expect(errorCodes(result)).toContain('EDGE_DUPLICATE');
    expect(errorCodes(result)).toContain('EDGE_MISSING');
    expect(statusOf(result, 'edges')).toBe('fail');
    expect(result.errors.some((e) => e.message.includes('Edge piece UR appears 2 times'))).toBe(true);
    expect(result.errors.some((e) => e.message.includes('Edge piece UF is missing'))).toBe(true);
  });

  it('rejects an impossible corner colour combination with a precise message', () => {
    const colors = editedSolved({ 8: 'U', 9: 'U', 20: 'F' }); // U9, R1, F3 = U, U, F
    const result = validateFacelets(colors);
    expect(result.valid).toBe(false);
    expect(errorCodes(result)).toContain('CORNER_IMPOSSIBLE');
    expect(
      result.errors.some((e) => e.message.includes('Corner position URF (U9=U, R1=U, F3=F)')),
    ).toBe(true);
    expect(statusOf(result, 'corners')).toBe('fail');
    expect(statusOf(result, 'cornerOrientation')).toBe('skipped');
    expect(statusOf(result, 'parity')).toBe('skipped');
  });

  it('rejects an impossible edge colour combination with a precise message', () => {
    const colors = editedSolved({ 10: 'U' }); // R2 becomes white: U6, R2 = U, U
    const result = validateFacelets(colors);
    expect(result.valid).toBe(false);
    expect(errorCodes(result)).toContain('EDGE_IMPOSSIBLE');
    expect(
      result.errors.some((e) => e.message.includes('Edge position UR (U6=U, R2=U)')),
    ).toBe(true);
    expect(statusOf(result, 'edges')).toBe('fail');
    expect(statusOf(result, 'edgeOrientation')).toBe('skipped');
    expect(statusOf(result, 'parity')).toBe('skipped');
  });

  it('swapping two stickers of the same colour leaves the cube solved', () => {
    const colors = createSolvedFacelets();
    [colors[5], colors[7]] = [colors[7], colors[5]]; // U6 <-> U8, both white
    const result = validateFacelets(colors);
    expect(result.valid).toBe(true);
    expect(result.cube).toEqual(createSolvedCube());
  });
});

describe('known invalid-facelet patterns and message quality', () => {
  it('every invalid result carries at least one error with a non-empty, human-readable message', () => {
    const broken: FaceletCube[] = [
      editedSolved({ 0: 'R' }),
      (() => {
        const c = createSolvedFacelets();
        [c[4], c[13]] = [c[13], c[4]];
        return c;
      })(),
      toFacelets({ ...createSolvedCube(), co: [1, 0, 0, 0, 0, 0, 0, 0] }),
      toFacelets({ ...createSolvedCube(), eo: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }),
      toFacelets({ ...createSolvedCube(), cp: [1, 0, 2, 3, 4, 5, 6, 7] }),
    ];
    for (const colors of broken) {
      const result = validateFacelets(colors);
      expect(result.valid).toBe(false);
      expect(result.cube).toBeNull();
      expect(result.errors.length).toBeGreaterThan(0);
      for (const error of result.errors) {
        expect(error.message.length).toBeGreaterThan(10);
        expect(error.check.length).toBeGreaterThan(0);
        expect(error.code.length).toBeGreaterThan(0);
      }
      expect(result.checks.some((check) => check.status === 'fail')).toBe(true);
    }
  });
});

describe('checkCubieLegality', () => {
  it('accepts solved and randomly scrambled legal cubie cubes', () => {
    expect(checkCubieLegality(createSolvedCube())).toEqual({ valid: true, problems: [] });
    const state = scramble("R U2 F' L D B2 R' U2 F");
    expect(checkCubieLegality(state).valid).toBe(true);
  });

  it('reports structural, orientation and parity problems', () => {
    const badCo = cloneCubieCube(createSolvedCube());
    badCo.co[0] = 3;
    expect(checkCubieLegality(badCo).valid).toBe(false);

    const badEo = cloneCubieCube(createSolvedCube());
    badEo.eo[0] = 0.5;
    expect(checkCubieLegality(badEo).valid).toBe(false);

    const oddCorner = cloneCubieCube(createSolvedCube());
    [oddCorner.cp[0], oddCorner.cp[1]] = [oddCorner.cp[1], oddCorner.cp[0]];
    expect(checkCubieLegality(oddCorner).problems).toEqual([
      'Corner and edge permutation parities differ.',
    ]);

    const badArray = cloneCubieCube(createSolvedCube());
    badArray.ep = badArray.ep.slice(0, 11);
    expect(checkCubieLegality(badArray).valid).toBe(false);

    const nonPermutation = cloneCubieCube(createSolvedCube());
    nonPermutation.cp[0] = 1;
    expect(checkCubieLegality(nonPermutation).valid).toBe(false);
  });
});
