import { describe, expect, it } from 'vitest';
import {
  applyMove,
  applyMoves,
  createSolvedCube,
  cubieCubeEquals,
  formatAlgorithm,
  invertMove,
  isSolvedCube,
  parseAlgorithm,
  parseMove,
  toFacelets,
  validateFacelets,
} from '../../src/cube';
import type { CubieCube, Move, MoveSymbol } from '../../src/cube';

function sequence(notation: string): CubieCube {
  return applyMoves(createSolvedCube(), parseAlgorithm(notation));
}

function repeat(move: Move, times: number): CubieCube {
  let state = createSolvedCube();
  for (let i = 0; i < times; i++) state = applyMove(state, move);
  return state;
}

const SOLVED = createSolvedCube();

describe('slice move representation', () => {
  it('M cycles UF -> DF -> DB -> UB and flips the four M-slice edges once per quarter turn', () => {
    const expected: CubieCube = {
      cp: [0, 1, 2, 3, 4, 5, 6, 7],
      co: [0, 0, 0, 0, 0, 0, 0, 0],
      ep: [0, 3, 2, 7, 4, 1, 6, 5, 8, 9, 10, 11],
      eo: [0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0],
    };
    expect(applyMove(SOLVED, parseMove('M'))).toEqual(expected);
  });

  it('M2 swaps UF <-> DB and DF <-> UB without net flips', () => {
    const expected: CubieCube = {
      cp: [0, 1, 2, 3, 4, 5, 6, 7],
      co: [0, 0, 0, 0, 0, 0, 0, 0],
      ep: [0, 7, 2, 5, 4, 3, 6, 1, 8, 9, 10, 11],
      eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    };
    expect(applyMove(SOLVED, parseMove('M2'))).toEqual(expected);
  });

  it("M' is the inverse of M and moves pieces the other way", () => {
    const m = parseMove('M');
    const mPrime = parseMove("M'");
    expect(cubieCubeEquals(applyMove(SOLVED, mPrime), applyMove(SOLVED, m))).toBe(false);
    expect(repeat(mPrime, 3)).toEqual(applyMove(SOLVED, m));
    expect(repeat(m, 3)).toEqual(applyMove(SOLVED, mPrime));
    expect(applyMove(applyMove(SOLVED, m), mPrime)).toEqual(SOLVED);
    expect(applyMove(SOLVED, mPrime).ep).toEqual([0, 5, 2, 1, 4, 7, 6, 3, 8, 9, 10, 11]);
    expect(applyMove(SOLVED, mPrime).eo).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0]);
  });

  it('E cycles FR -> BR -> BL -> FL and flips the four E-slice edges', () => {
    const expected: CubieCube = {
      cp: [0, 1, 2, 3, 4, 5, 6, 7],
      co: [0, 0, 0, 0, 0, 0, 0, 0],
      ep: [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 8],
      eo: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
    };
    expect(applyMove(SOLVED, parseMove('E'))).toEqual(expected);
  });

  it('E2 swaps FR <-> BL and FL <-> BR without net flips', () => {
    const expected: CubieCube = {
      cp: [0, 1, 2, 3, 4, 5, 6, 7],
      co: [0, 0, 0, 0, 0, 0, 0, 0],
      ep: [0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 8, 9],
      eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    };
    expect(applyMove(SOLVED, parseMove('E2'))).toEqual(expected);
  });

  it('E\' is the inverse of E', () => {
    expect(applyMove(applyMove(SOLVED, parseMove('E')), parseMove("E'"))).toEqual(SOLVED);
    expect(applyMove(SOLVED, parseMove("E'")).ep).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 11, 8, 9, 10]);
  });

  it('S cycles UR -> DR -> DL -> UL and flips the four S-slice edges', () => {
    const expected: CubieCube = {
      cp: [0, 1, 2, 3, 4, 5, 6, 7],
      co: [0, 0, 0, 0, 0, 0, 0, 0],
      ep: [2, 1, 6, 3, 0, 5, 4, 7, 8, 9, 10, 11],
      eo: [1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0],
    };
    expect(applyMove(SOLVED, parseMove('S'))).toEqual(expected);
  });

  it('S2 swaps UR <-> DL and UL <-> DR without net flips', () => {
    const expected: CubieCube = {
      cp: [0, 1, 2, 3, 4, 5, 6, 7],
      co: [0, 0, 0, 0, 0, 0, 0, 0],
      ep: [6, 1, 4, 3, 2, 5, 0, 7, 8, 9, 10, 11],
      eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    };
    expect(applyMove(SOLVED, parseMove('S2'))).toEqual(expected);
  });

  it("S' is the inverse of S", () => {
    expect(applyMove(applyMove(SOLVED, parseMove('S')), parseMove("S'"))).toEqual(SOLVED);
    expect(applyMove(SOLVED, parseMove("S'")).ep).toEqual([4, 1, 0, 3, 6, 5, 2, 7, 8, 9, 10, 11]);
  });

  it('every slice move leaves all corners untouched', () => {
    for (const symbol of ['M', 'E', 'S'] as const) {
      for (const amount of [1, 2, 3] as const) {
        const state = applyMove(SOLVED, { symbol, amount });
        expect(state.cp).toEqual(SOLVED.cp);
        expect(state.co).toEqual(SOLVED.co);
        expect(state.ep).not.toEqual(SOLVED.ep);
      }
    }
  });

  it('each slice move has order 4', () => {
    for (const symbol of ['M', 'E', 'S'] as const) {
      const move: Move = { symbol, amount: 1 };
      expect(isSolvedCube(repeat(move, 3))).toBe(false);
      expect(isSolvedCube(repeat(move, 4))).toBe(true);
    }
  });
});

describe('slice moves in terms of face turns and rotations', () => {
  const relations: readonly [string, MoveSymbol][] = [
    ["R L' M'", 'x'],
    ["R M' L'", 'x'],
    ["L' x' R", 'M'],
    ["U E' D'", 'y'],
    ["D' y' U", 'E'],
    ["F S B'", 'z'],
    ["F' z B", 'S'],
  ];

  it("x = R L' M', y = U E' D', z = F S B' and the solved forms for M, E, S", () => {
    for (const [notation, expectedSymbol] of relations) {
      const got = sequence(notation);
      const expected = applyMove(SOLVED, { symbol: expectedSymbol, amount: 1 });
      expect(formatAlgorithm(parseAlgorithm(notation))).toBe(notation);
      expect(got, `${notation} === ${expectedSymbol}`).toEqual(expected);
    }
  });

  it('x, y, z are whole-cube rotations: all 8 corners and all 12 edges move', () => {
    for (const symbol of ['x', 'y', 'z'] as const) {
      const state = applyMove(SOLVED, { symbol, amount: 1 });
      expect(state.cp.every((piece, i) => piece !== i)).toBe(true);
      expect(state.ep.every((piece, i) => piece !== i)).toBe(true);
      expect(state.co.reduce((a, b) => a + b, 0) % 3).toBe(0);
      expect(state.eo.reduce((a, b) => a + b, 0) % 2).toBe(0);
    }
  });

  it('x commutes with R, L and M (same axis) but not with U', () => {
    for (const other of ['R', 'L', 'M'] as const) {
      expect(sequence(`x ${other}`)).toEqual(sequence(`${other} x`));
    }
    expect(sequence('x U')).not.toEqual(sequence('U x'));
  });

  it('M2 U M2 U2 M2 U M2 is the H-perm: corners untouched, edges swapped in pairs, order 2', () => {
    const hPerm = parseAlgorithm('M2 U M2 U2 M2 U M2');
    const state = applyMoves(SOLVED, hPerm);
    expect(state.cp).toEqual(SOLVED.cp);
    expect(state.co).toEqual(SOLVED.co);
    expect(state.eo.every((flip) => flip === 0)).toBe(true);
    // H-perm swaps opposite edges in pairs: exactly 4 edges move, and
    // applying it twice returns to solved.
    expect(state.ep.filter((piece, i) => piece !== i)).toHaveLength(4);
    expect(isSolvedCube(applyMoves(state, hPerm))).toBe(true);
    // State stays a legal cube state.
    expect(validateFacelets(toFacelets(state)).valid).toBe(true);
  });

  it('inverting a slice or rotation move via invertMove indexes the right table', () => {
    for (const symbol of ['M', 'E', 'S', 'x', 'y', 'z'] as const) {
      const move: Move = { symbol, amount: 1 };
      expect(applyMove(applyMove(SOLVED, move), invertMove(move))).toEqual(SOLVED);
    }
  });
});

describe('slice and rotation moves under fixed-centre legality', () => {
  function legality(notation: string) {
    return validateFacelets(toFacelets(sequence(notation)));
  }

  it('a lone slice or rotation quarter turn has odd edge parity and even corner parity', () => {
    // These moves conceptually carry centres with them. With centres pinned
    // by the cubie model they fall outside the fixed-centre legal group.
    for (const notation of ["M", "M'", 'E', "E'", 'S', "S'", 'x', "x'", 'y', "y'", 'z', "z'"]) {
      const result = legality(notation);
      expect(result.valid, notation).toBe(false);
      expect(result.errors.map((error) => error.code), notation).toEqual(['PARITY']);
    }
  });

  it('even slice/rotation quarter-turn parity stays reachable with fixed centres', () => {
    for (const notation of [
      'M2',
      "E2",
      'S2',
      'x2',
      'y2',
      'z2',
      "M U M'",
      "M' U M",
      "E R E'",
      "S F S'",
      "x R x'",
      "x y'",
      'M2 U M2 U2 M2 U M2',
      "M' U M' U M' U2 M U M U M U2", // edge-flip algorithm
    ]) {
      const result = legality(notation);
      expect(result.valid, notation).toBe(true);
      expect(result.cube, notation).toEqual(sequence(notation));
    }
  });

  it('inverting algorithms that contain slices and rotations returns to solved', () => {
    for (const notation of ["M' U M' U M' U2 M U M U M U2", 'x2', "x M2 x'", 'M U M\' E S2']) {
      const moves = parseAlgorithm(notation);
      const transformed = applyMoves(SOLVED, moves);
      expect(isSolvedCube(transformed), notation).toBe(false);
      const inverse = moves
        .slice()
        .reverse()
        .map((move) => invertMove(move));
      expect(isSolvedCube(applyMoves(transformed, inverse)), notation).toBe(true);
    }
  });
});
