import { describe, expect, it } from 'vitest';
import {
  FACES,
  MOVE_SYMBOLS,
  SOLVED_FACELETS,
  allFaceMoves,
  applyMove,
  applyMoves,
  cloneCubieCube,
  composeCubes,
  createSolvedCube,
  cubieCubeEquals,
  getMoveCube,
  invertCube,
  invertMove,
  isSolvedCube,
  parseMove,
  toFacelets,
  validateFacelets,
  type CubieCube,
  type FaceletColor,
  type Move,
  type MoveAmount,
  type MoveSymbol,
} from '../../src/cube';
import { createSeededRandom } from '../../src/utils/random';
import { oracleApplyMoveToFacelets, oracleApplyMoves, oracleCubieMove } from './helpers';

const AMOUNTS: readonly MoveAmount[] = [1, 2, 3];

function afterAlgorithm(algorithm: string): CubieCube {
  const moves = algorithm
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => parseMove(token));
  return applyMoves(createSolvedCube(), moves);
}

function seededScrambles(count: number): Move[][] {
  const random = createSeededRandom(20261228);
  const axisPairs: readonly (readonly [MoveSymbol, MoveSymbol])[] = [
    ['U', 'D'],
    ['R', 'L'],
    ['F', 'B'],
  ];
  const scrambles: Move[][] = [];
  for (let s = 0; s < count; s++) {
    const moves: Move[] = [];
    let lastAxis = -1;
    for (let i = 0; i < 15; i++) {
      let axis = Math.floor(random() * 3);
      if (axis === lastAxis) axis = (axis + 1) % 3;
      lastAxis = axis;
      const pair = axisPairs[axis];
      const symbol = pair[random() < 0.5 ? 0 : 1];
      const amount = (1 + Math.floor(random() * 3)) as MoveAmount;
      moves.push({ symbol, amount });
    }
    scrambles.push(moves);
  }
  return scrambles;
}

describe('move tables vs independent 3D facelet oracle', () => {
  it('matches the oracle for every face turn (6 faces x 3 amounts)', () => {
    expect(allFaceMoves()).toHaveLength(18);
    for (const move of allFaceMoves()) {
      const expectedCube = oracleCubieMove(move.symbol, move.amount);
      expect(getMoveCube(move), `cube table ${move.symbol}${move.amount}`).toEqual(expectedCube);

      const expectedFacelets = oracleApplyMoveToFacelets(
        SOLVED_FACELETS,
        move.symbol,
        move.amount,
      );
      expect(toFacelets(applyMove(createSolvedCube(), move)), `facelets ${move.symbol}`).toEqual(
        expectedFacelets,
      );
    }
  });

  it('matches the oracle for all 12 symbols and all 3 amounts (faces, slices, rotations)', () => {
    for (const symbol of MOVE_SYMBOLS) {
      for (const amount of AMOUNTS) {
        expect(getMoveCube({ symbol, amount }), `${symbol} amount ${amount}`).toEqual(
          oracleCubieMove(symbol, amount),
        );
      }
    }
  });

  it('applies moves correctly to scrambled states', () => {
    const scrambles = seededScrambles(12);

    for (const scramble of scrambles) {
      const start = applyMoves(createSolvedCube(), scramble);
      const startFacelets = toFacelets(start);

      for (const move of allFaceMoves()) {
        const moved = applyMove(start, move);
        const oracleFacelets = oracleApplyMoveToFacelets(startFacelets, move.symbol, move.amount);
        const validation = validateFacelets(oracleFacelets);
        expect(validation.valid, 'oracle state must remain legal').toBe(true);
        expect(validation.cube, 'decoded oracle state').toEqual(moved);
        expect(toFacelets(moved)).toEqual(oracleFacelets);
      }

      for (const symbol of MOVE_SYMBOLS) {
        for (const amount of AMOUNTS) {
          const expected = composeCubes(start, oracleCubieMove(symbol, amount));
          expect(applyMove(start, { symbol, amount }), `${symbol}${amount} on scramble`).toEqual(
            expected,
          );
        }
      }
    }
  });

  it('matches the oracle after a whole scramble', () => {
    const scrambles = seededScrambles(10);
    for (const scramble of scrambles) {
      const engineFacelets = toFacelets(applyMoves(createSolvedCube(), scramble));
      expect(engineFacelets).toEqual(oracleApplyMoves(SOLVED_FACELETS, scramble));
    }
  });
});

describe('explicit hand-checked move outcomes', () => {
  const solved = createSolvedCube();

  it('U moves the top rows F -> L -> B -> R -> F and leaves everything else', () => {
    const facelets = toFacelets(applyMove(solved, parseMove('U')));
    const expected: FaceletColor[] = (
      'UUUUUUUUU' + // U face (all white, rotated)
      'BBBRRRRRR' + // R: top row replaced by old B
      'RRRFFFFFF' + // F: top row replaced by old R
      'DDDDDDDDD' + // D untouched
      'FFFLLLLLL' + // L: top row replaced by old F
      'LLLBBBBBB' // B: top row replaced by old L
    ).split('') as FaceletColor[];
    expect(facelets).toEqual(expected);
  });

  it('R moves the right columns U -> B -> D -> F -> U', () => {
    const facelets = toFacelets(applyMove(solved, parseMove('R')));
    const expected = (
      'UUFUUFUUF' + // U right column <- F
      'RRRRRRRRR' +
      'FFDFFDFFD' + // F right column <- D
      'DDBDDBDDB' + // D right column <- B
      'LLLLLLLLL' +
      'UBBUBBUBB' // B left column (seen from behind) <- U
    ).split('');
    expect(facelets).toEqual(expected);
  });

  it('F moves columns U -> R -> D -> L -> U and rotates F', () => {
    const facelets = toFacelets(applyMove(solved, parseMove('F')));
    const expected = (
      'UUUUUULLL' + // U bottom row <- L
      'URRURRURR' + // R left column <- U
      'FFFFFFFFF' +
      'RRRDDDDDD' + // D top row <- R
      'LLDLLDLLD' + // L right column <- D
      'BBBBBBBBB'
    ).split('');
    expect(facelets).toEqual(expected);
  });

  it('R U R\' U\' (sexy move) swaps two pairs of corners, 3-cycles edges and has order 6', () => {
    const cube = afterAlgorithm("R U R' U'");
    expect(isSolvedCube(cube)).toBe(false);
    // Corners: URF <-> DFR and ULB <-> UBR (two transpositions = even).
    expect(cube.cp).toEqual([4, 1, 3, 2, 0, 5, 6, 7]);
    // Edges: the UR piece -> FR -> BR -> UR 3-cycle (even), matching the even
    // corner permutation as cube legality requires.
    expect(cube.ep).toEqual([8, 1, 2, 0, 4, 5, 6, 7, 3, 9, 10, 11]);
    // Every edge is still oriented after R U R' U' (only R/U turns: EO is preserved).
    expect(cube.eo.every((flip) => flip === 0)).toBe(true);
  });
});

function parseSexy(): Move[] {
  return ["R", "U", "R'", "U'"].map((token) => parseMove(token));
}

describe('inverses and orders', () => {
  it('inverse move undoes every face, slice and rotation move', () => {
    for (const symbol of MOVE_SYMBOLS) {
      for (const amount of AMOUNTS) {
        const move: Move = { symbol, amount };
        const inverse = invertMove(move);
        expect(invertMove(inverse)).toEqual(move);
        const state = applyMove(createSolvedCube(), move);
        expect(isSolvedCube(applyMove(state, inverse)), `${symbol} then inverse`).toBe(true);
        // Order does not matter for a move and its own inverse.
        expect(isSolvedCube(applyMove(applyMove(createSolvedCube(), inverse), move))).toBe(true);
      }
    }
  });

  it('a face move followed by its inverse returns the original scrambled state', () => {
    const random = createSeededRandom(7);
    for (const scramble of seededScrambles(20)) {
      const start = applyMoves(createSolvedCube(), scramble);
      const face = FACES[Math.floor(random() * FACES.length)];
      const amount = (1 + Math.floor(random() * 3)) as MoveAmount;
      const move: Move = { symbol: face, amount };
      const result = applyMove(applyMove(start, move), invertMove(move));
      expect(result, `${face}${amount} undone`).toEqual(start);
    }
  });

  it('four quarter turns of every symbol return the solved cube', () => {
    for (const symbol of MOVE_SYMBOLS) {
      let state = createSolvedCube();
      for (let i = 0; i < 4; i++) state = applyMove(state, { symbol, amount: 1 });
      expect(isSolvedCube(state), `${symbol}^4`).toBe(true);
    }
  });

  it('half turn is two quarter turns and has order 2', () => {
    for (const symbol of MOVE_SYMBOLS) {
      const once = applyMove(createSolvedCube(), { symbol, amount: 1 });
      const twice = applyMove(once, { symbol, amount: 1 });
      expect(twice).toEqual(applyMove(createSolvedCube(), { symbol, amount: 2 }));
      expect(isSolvedCube(applyMove(twice, { symbol, amount: 2 }))).toBe(true);
    }
  });

  it('three quarter turns equal the prime', () => {
    for (const symbol of MOVE_SYMBOLS) {
      const once = applyMove(createSolvedCube(), { symbol, amount: 1 });
      const thrice = applyMove(applyMove(once, { symbol, amount: 1 }), { symbol, amount: 1 });
      expect(thrice).toEqual(applyMove(createSolvedCube(), { symbol, amount: 3 }));
    }
  });

  it('prime is undone by the plain move', () => {
    for (const symbol of MOVE_SYMBOLS) {
      const state = applyMove(applyMove(createSolvedCube(), { symbol, amount: 3 }), {
        symbol,
        amount: 1,
      });
      expect(isSolvedCube(state), `${symbol}' ${symbol}`).toBe(true);
    }
  });

  it('(R U) has order 105', () => {
    const sequence = [parseMove('R'), parseMove('U')];
    let state = createSolvedCube();
    for (let i = 0; i < 104; i++) state = applyMoves(state, sequence);
    expect(isSolvedCube(state)).toBe(false);
    state = applyMoves(state, sequence);
    expect(isSolvedCube(state)).toBe(true);
  });

  it('(R U R\' U\') has order 6', () => {
    const sequence = parseSexy();
    let state = createSolvedCube();
    for (let i = 0; i < 5; i++) state = applyMoves(state, sequence);
    expect(isSolvedCube(state)).toBe(false);
    state = applyMoves(state, sequence);
    expect(isSolvedCube(state)).toBe(true);
  });

  it('T-perm (R U R\' U\' R\' F R2 U\' R\' U\' R U R\' F\') has order 2', () => {
    const tPerm = afterAlgorithm("R U R' U' R' F R2 U' R' U' R U R' F'");
    expect(isSolvedCube(tPerm)).toBe(false);
    expect(isSolvedCube(composeCubes(tPerm, tPerm))).toBe(true);
    // A T-perm swaps exactly two corners and two edges and keeps orientations.
    expect(tPerm.cp.filter((piece, i) => piece !== i)).toHaveLength(2);
    expect(tPerm.ep.filter((piece, i) => piece !== i)).toHaveLength(2);
    expect(tPerm.co.every((twist) => twist === 0)).toBe(true);
    expect(tPerm.eo.every((flip) => flip === 0)).toBe(true);
  });
});

describe('composition, inversion and state comparison', () => {
  const solved = createSolvedCube();

  it('solved is the identity for composition', () => {
    for (const scramble of seededScrambles(5)) {
      const state = applyMoves(solved, scramble);
      expect(composeCubes(solved, state)).toEqual(state);
      expect(composeCubes(state, solved)).toEqual(state);
    }
  });

  it('composeCubes(a, b) means "apply a, then b"', () => {
    const a = applyMoves(solved, seededScrambles(1)[0]);
    const b = applyMove(solved, parseMove("F'"));
    expect(composeCubes(a, b)).toEqual(applyMove(a, parseMove("F'")));
  });

  it('invertCube is a two-sided group inverse', () => {
    for (const scramble of seededScrambles(8)) {
      const state = applyMoves(solved, scramble);
      const inverse = invertCube(state);
      expect(isSolvedCube(composeCubes(state, inverse))).toBe(true);
      expect(isSolvedCube(composeCubes(inverse, state))).toBe(true);
      expect(invertCube(inverse)).toEqual(state);
    }
  });

  it('composition is associative', () => {
    const [shuffleA, shuffleB, shuffleC] = seededScrambles(3);
    const a = applyMoves(solved, shuffleA);
    const b = applyMoves(solved, shuffleB);
    const c = applyMoves(solved, shuffleC);
    expect(composeCubes(composeCubes(a, b), c)).toEqual(composeCubes(a, composeCubes(b, c)));
  });

  it('cubieCubeEquals distinguishes states and matches deep equality', () => {
    const a = applyMoves(solved, seededScrambles(1)[0]);
    const b = cloneCubieCube(a);
    expect(cubieCubeEquals(a, b)).toBe(true);
    b.eo[0] = b.eo[0] === 1 ? 0 : 1;
    expect(cubieCubeEquals(a, b)).toBe(false);
  });

  it('applying moves never mutates the input state or returns shared arrays', () => {
    const start = applyMoves(solved, seededScrambles(1)[0]);
    const snapshot = cloneCubieCube(start);
    const next = applyMove(start, parseMove('R'));
    expect(start).toEqual(snapshot);
    next.cp[0] = 99;
    expect(start.cp[0]).not.toBe(99);
    expect(getMoveCube(parseMove('R')).cp[0]).not.toBe(99);
  });
});
